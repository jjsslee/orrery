import type { AlarmMetric, MonitoringResource, ResourceNode } from '@orrery/shared';
import { queriesForNode, type MetricQuery } from './cloudwatch.ts';

/** Only application load balancers confirmed on this Target Group in the same account and region. */
export function targetGroupAlbs(node: ResourceNode, account: string): string[] {
  if (node.type !== 'target-group') return [];
  const prefix = `arn:${node.nativeId.split(':')[1]}:elasticloadbalancing:${node.region}:${account}:`;
  if (!node.nativeId.startsWith(prefix + 'targetgroup/')) return [];
  let arns: unknown;
  try { arns = JSON.parse(String(node.props._applicationLoadBalancers ?? '[]')); } catch { return []; }
  return Array.isArray(arns) ? arns.filter((arn): arn is string => typeof arn === 'string' && arn.startsWith(prefix + 'loadbalancer/app/')) : [];
}

interface Target { key: string; contextId?: string }
function dimensionKey(region: string, namespace: string, dimensions: Record<string, string>) {
  return JSON.stringify([region, namespace, Object.keys(dimensions).sort().map(name => [name, dimensions[name]])]);
}

/** One index per snapshot. Duplicate dimensions across resources are ambiguous, never first-match. */
export function alarmIndex(resources: Iterable<ResourceNode | MonitoringResource>, account?: string) {
  const index = new Map<string, Target | null>();
  function add(region: string, namespace: string, dimensions: Record<string, string>, target: Target) {
    const key = dimensionKey(region, namespace, dimensions);
    const prior = index.get(key);
    if (prior === undefined) index.set(key, target);
    else if (prior && (prior.key !== target.key || prior.contextId !== target.contextId)) index.set(key, null);
  }
  for (const resource of resources) {
    const node: ResourceNode = 'key' in resource
      ? { ...resource, id: resource.key, category: 'compute', status: 'unknown' }
      : resource;
    const register = (source: ResourceNode, contextId?: string) => {
      const seen = new Set<MetricQuery['dims']>();
      for (const q of queriesForNode(source)) {
        // Metrics for the same preset share the dimension array.
        if (!q.dims.length || seen.has(q.dims)) continue;
        seen.add(q.dims);
        const dimensions = Object.fromEntries(q.dims.map(d => [d.Name!, d.Value!]));
        add(q.region ?? node.region, q.spec.namespace, dimensions, { key: node.id, contextId });
      }
    };
    if (node.type === 'target-group') {
      const contexts = 'key' in resource ? resource.metricContexts ?? []
        : targetGroupAlbs(node, account ?? '').map(arn => ({ id: arn, region: node.region, loadBalancerArn: arn }));
      for (const context of contexts) {
        if (context.region === node.region) register({ ...node, props: { ...node.props, _metricLoadBalancerArn: context.loadBalancerArn } }, context.id);
      }
      continue;
    }
    register(node);
    if (node.type === 'elasticache' && (node.props['노드'] || node.props._cacheClusterId !== node.nativeId)) {
      add(node.region, 'AWS/ElastiCache', { ReplicationGroupId: node.nativeId }, { key: node.id });
      for (const id of String(node.props['노드'] ?? '').split(',').map(s => s.trim()).filter(Boolean)) {
        add(node.region, 'AWS/ElastiCache', { CacheClusterId: id }, { key: node.id });
      }
    }
  }
  return (region: string, metric: AlarmMetric) => {
    const { namespace, dimensions } = metric;
    if (!namespace) return;
    const direct = index.get(dimensionKey(region, namespace, dimensions));
    if (!direct) return;
    const parent: Record<string, string> | undefined = namespace === 'AWS/ApplicationELB' && dimensions.TargetGroup ? { LoadBalancer: dimensions.LoadBalancer }
      : namespace === 'AWS/ECS' && dimensions.ServiceName ? { ClusterName: dimensions.ClusterName } : undefined;
    const parentKey = parent ? index.get(dimensionKey(region, namespace, parent))?.key : undefined;
    return { ...direct, parentKey };
  };
}
