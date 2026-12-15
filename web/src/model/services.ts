import type { ResourceEdge, ResourceGraph, ResourceNode } from '@orrery/shared';

export interface Step {
  node: ResourceNode;
  edge: ResourceEdge;
}
export interface Assignment {
  reason: 'tag' | 'direct' | 'via' | 'many' | 'weak' | 'alone';
  service?: string;
  paths: Map<string, Step[]>;
}

const serviceTag = (node: ResourceNode) => node.tags?.Service?.trim() || undefined;
const relay = new Set(['ecs-service', 'lambda', 'ec2-instance', 'target-group', 'load-balancer', 'cloudfront', 'api-gateway']);
const infrastructure = new Set(['configuration-target', 'vpc', 'subnet', 'vpc-endpoint', 'route53-zone']);

// A dependency may inherit its client's service. A shared role, key, security
// group or subnet must never lend a service to its clients.
export function serviceAssignments(graph: ResourceGraph) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const evidence = new Map<string, Map<string, Step>>();
  const connected = new Set<string>();
  function add(target: ResourceNode, node: ResourceNode, edge: ResourceEdge) {
    if (serviceTag(target) || infrastructure.has(target.type)) return;
    const steps = evidence.get(target.id) ?? new Map<string, Step>();
    if (!steps.has(node.id)) steps.set(node.id, { node, edge });
    evidence.set(target.id, steps);
  }

  for (const edge of graph.edges) {
    const a = nodes.get(edge.source), b = nodes.get(edge.target);
    if (!a || !b || a === b) continue;
    connected.add(a.id);
    connected.add(b.id);
    switch (edge.kind) {
      case 'targets': case 'invokes': case 'origin':
        add(a,b,edge);
        add(b,a,edge);
        break;
      case 'member':
        add(a,b,edge);
        break;
      case 'assumes':
        if (!infrastructure.has(a.type)) add(b,a,edge);
        break;
      case 'attached':
        if (a.type === 'ecs-service' && b.type === 'ec2-instance') {
          add(a,b,edge);
          add(b,a,edge);
        } else if (!infrastructure.has(a.type) && ['security-group','waf-acl','acm-certificate'].includes(b.type)) {
          add(b,a,edge);
        }
        break;
      case 'references':
        if (!infrastructure.has(a.type)) add(b,a,edge);
        if (b.type === 'lambda' && ['scheduler','step-function','appsync-api'].includes(a.type)) add(a,b,edge);
        break;
    }
  }

  // Always classify on the unfiltered graph. Hiding a conflicting candidate
  // must not promote a tentative match. Keep a shortest witness per tag.
  const assignments = new Map<string, Assignment>();
  for (const node of graph.nodes) {
    const tag = serviceTag(node);
    const paths = new Map<string,Step[]>();
    const steps = evidence.get(node.id);
    for (const first of steps?.values() ?? []) {
      const direct = serviceTag(first.node);
      if (direct) {
        paths.set(direct, [first]);
      } else if (relay.has(first.node.type)) {
        for (const second of evidence.get(first.node.id)?.values() ?? []) {
          const via = serviceTag(second.node);
          if (via && !paths.has(via)) paths.set(via, [first, second]);
        }
      }
    }
    const service = tag ?? (paths.size === 1 ? paths.keys().next().value : undefined);
    const reason = tag ? 'tag' : paths.size > 1 ? 'many' : service ? (paths.get(service)?.length === 1 ? 'direct' : 'via')
      : connected.has(node.id) ? 'weak' : 'alone';
    assignments.set(node.id, { reason, service, paths });
  }
  return assignments;
}
