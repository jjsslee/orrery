import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AlarmRecord, ResourceNode } from '@orrery/shared';
import { assembleGraph } from '../graph/assemble.ts';
import { graphAlarmInfos, mapAlarms } from './alarms.ts';
import { graphResources } from './resources.ts';

const scope = { account: '000000000000', region: 'ap-northeast-2', source: 'profile:demo' };
const node = (type: ResourceNode['type'], nativeId: string, props: ResourceNode['props'] = {}): ResourceNode => ({
  id: `${type}:${nativeId}`, type, nativeId, name: nativeId, props, region: scope.region, category: 'compute', status: 'healthy',
});
const alarm = (name: string, namespace: string, dimensions: Record<string, string>, region = scope.region): AlarmRecord => ({
  name, type: 'metric', region, state: 'ALARM', metrics: [{ namespace, dimensions }], mapping: 'unresolved', resourceKeys: [],
});
function mapped(nodes: ResourceNode[], alarms: AlarmRecord[]) {
  const graph = assembleGraph([{ nodes, edges: [], alarms: graphAlarmInfos(alarms) }], [], scope);
  const resources = graphResources(graph);
  return { nodes: graph.nodes, alarms: mapAlarms(alarms, resources), keys: resources.map(resource => resource.key) };
}

test('both views require the same namespace, metric region and complete dimension set', () => {
  const fn = { FunctionName: 'demo' };
  const { nodes, alarms, keys } = mapped([node('lambda', 'demo'), node('cloudfront', 'dist')], [
    alarm('wrong namespace', 'Custom/Stats', fn),
    alarm('wrong region', 'AWS/Lambda', fn, 'us-west-2'),
    alarm('extra dimension', 'AWS/Lambda', { ...fn, Resource: 'demo:version' }),
    alarm('direct', 'AWS/Lambda', fn),
    alarm('global', 'AWS/CloudFront', { DistributionId: 'dist', Region: 'Global' }, 'us-east-1'),
    alarm('wrong global region', 'AWS/CloudFront', { DistributionId: 'dist', Region: 'Global' }),
  ]);
  assert.deepEqual(nodes.map(n => n.alarms), [['direct'], ['global']]);
  assert.deepEqual(alarms.map(a => a.resourceKeys), [[], [], [], [keys[0]], [keys[1]], []]);
});

test('ambiguous API names stay unresolved rather than raising either resource status', () => {
  const { nodes, alarms } = mapped(['first', 'second'].map(id => ({ ...node('api-gateway', id), name: 'same' })), [
    alarm('ambiguous', 'AWS/ApiGateway', { ApiName: 'same' }),
  ]);
  assert.deepEqual(nodes.map(n => n.status), ['healthy', 'healthy']);
  assert.equal(alarms[0].mapping, 'unresolved');
});

test('a target alarm requires a known ALB pair and reports the exact context, even for a second ALB', () => {
  const prefix = `arn:aws:elasticloadbalancing:${scope.region}:${scope.account}:`;
  const lbs = ['a', 'b', 'c'].map(name => prefix + 'loadbalancer/app/' + name + '/123');
  const tg = node('target-group', prefix + 'targetgroup/tg/456', { _applicationLoadBalancers: JSON.stringify(lbs.slice(0, 2)) });
  const { nodes, alarms, keys } = mapped([...lbs.map(arn => node('load-balancer', arn)), tg], [
    alarm('UnHealthyHostCount', 'AWS/ApplicationELB', { TargetGroup: 'targetgroup/tg/456', LoadBalancer: 'app/b/123' }),
    alarm('unrelated pair', 'AWS/ApplicationELB', { TargetGroup: 'targetgroup/tg/456', LoadBalancer: 'app/c/123' }),
    alarm('ALB only', 'AWS/ApplicationELB', { LoadBalancer: 'app/a/123' }),
  ]);
  assert.deepEqual(nodes.map(n => n.alarms), [['ALB only'], undefined, undefined, ['UnHealthyHostCount']]);
  assert.deepEqual(alarms.map(a => a.resourceKeys), [[keys[3]], [], [keys[0]]]);
  assert.deepEqual(alarms[0].contextIdsByResource?.[keys[3]], [lbs[1]]);
  assert.deepEqual(alarms[0].relatedResourceKeys, [keys[1]]);
  assert.equal(alarms[1].mapping, 'unresolved');
});

test('a service alarm is direct only on its service, even for a multi-metric expression', () => {
  const service = alarm('service', 'AWS/ECS', { ServiceName: 'api', ClusterName: 'prod' });
  service.metrics.push({ ...service.metrics[0], metric: 'MemoryUtilization' });
  const { nodes, alarms, keys } = mapped([node('ecs-cluster', 'prod'), node('ecs-service', 'prod/api')], [service]);
  assert.deepEqual(nodes.map(n => n.alarms), [undefined, ['service']]);
  assert.equal(nodes[1].props['경보'], 1);
  assert.deepEqual(alarms[0].resourceKeys, [keys[1]]);
  assert.deepEqual(alarms[0].relatedResourceKeys, [keys[0]]);
});

test('a foreign Target Group pair cannot match a local alarm with the same dimensions', () => {
  const prefix = `arn:aws:elasticloadbalancing:${scope.region}:111111111111:`;
  const tg = node('target-group', prefix + 'targetgroup/tg/456', { _applicationLoadBalancers: JSON.stringify([prefix + 'loadbalancer/app/b/123']) });
  const { nodes, alarms } = mapped([tg], [
    alarm('health', 'AWS/ApplicationELB', { TargetGroup: 'targetgroup/tg/456', LoadBalancer: 'app/b/123' }),
  ]);
  assert.equal(nodes[0].status, 'healthy');
  assert.equal(alarms[0].mapping, 'unresolved');
});

test('existing ElastiCache replication and member dimensions stay linked, without partial ID matches', () => {
  const { nodes, alarms, keys } = mapped([node('elasticache', 'demo', { _cacheClusterId: 'demo-001', 노드: 'demo-001, demo-002' })], [
    alarm('replica', 'AWS/ElastiCache', { ReplicationGroupId: 'demo' }),
    alarm('member', 'AWS/ElastiCache', { CacheClusterId: 'demo-002' }),
    alarm('partial', 'AWS/ElastiCache', { CacheClusterId: 'demo-0' }),
  ]);
  assert.deepEqual(nodes[0].alarms, ['replica', 'member']);
  assert.deepEqual(alarms.map(a => a.resourceKeys), [[keys[0]], [keys[0]], []]);
});
