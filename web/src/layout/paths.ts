import type { ResourceEdge, ResourceNode, ResourceType } from '@orrery/shared';
import { TYPE_META, LIVE_EDGE_KINDS } from '../model/types';
import { filterGraph, scopeOf, type SceneInput } from './scene';

const entryTypes: ResourceType[] = ['cloudfront','route53-zone','load-balancer','api-gateway','appsync-api'];
const priority = (n:ResourceNode) => {
  const rank = entryTypes.indexOf(n.type);
  return rank < 0 ? entryTypes.length : rank;
};

export function pathIndex(input: SceneInput) {
  const { byId, visible, edges, matched, ghosts, hiddenMatches, network } = filterGraph(input);
  const next = new Map<string,ResourceEdge[]>();
  const previous = new Map<string,Set<string>>();
  const seen = new Set<string>();
  for (const edge of edges) {
    if (!LIVE_EDGE_KINDS.has(edge.kind) && edge.kind !== 'references') continue;
    if (byId.get(edge.target)?.category === 'security') continue;
    // Collapse parallel listener/method details here. The inspector keeps the complete set.
    const key = JSON.stringify([edge.source,edge.target,edge.kind,edge.props?.pathPattern]);
    if (seen.has(key)) continue;
    seen.add(key);
    const outgoing = next.get(edge.source) ?? [];
    outgoing.push(edge);
    next.set(edge.source,outgoing);
    const incoming = previous.get(edge.target) ?? new Set();
    incoming.add(edge.source);
    previous.set(edge.target,incoming);
  }
  for (const outgoing of next.values()) {
    outgoing.sort((a,b) => Number(a.props?.priority ?? 0) - Number(b.props?.priority ?? 0)
      || priority(byId.get(a.target)!) - priority(byId.get(b.target)!) || a.target.localeCompare(b.target));
  }
  const choices = [...visible].map(id => byId.get(id)!).filter(n => !ghosts.has(n.id) &&
    (!input.networkFilter || matched.has(n.id) || n.id === input.selectedId))
    .sort((a,b) => Number(matched.has(b.id)) - Number(matched.has(a.id))
      || Number(next.has(b.id)) - Number(next.has(a.id)) || priority(a) - priority(b)
      || Number(!!TYPE_META[a.type].plate) - Number(!!TYPE_META[b.type].plate) || a.name.localeCompare(b.name));
  return { byId, next, previous, choices, matched, hiddenMatches, ghosts, network };
}
export type PathIndex = ReturnType<typeof pathIndex>;
export interface PathPoint {
  node: ResourceNode;
  depth: number;
  row: number;
  edge?: ResourceEdge;
  parent?: PathPoint;
  children: PathPoint[];
}
const MAX_DEPTH = 5, MAX_NODES = 60;

/** Find a visible upstream entry when locating a downstream resource, including through folded target groups. */
export function startFor(index: PathIndex, id: string) {
  let start = id, frontier = [id];
  const seen = new Set(frontier);
  for (let depth=0; depth < MAX_DEPTH && frontier.length; depth++) {
    const parents: string[] = [];
    for (const current of frontier) for (const parent of index.previous.get(current) ?? []) {
      if (seen.has(parent) || index.ghosts.has(parent)) continue;
      parents.push(parent);
      seen.add(parent);
      if (start === id || priority(index.byId.get(parent)!) < priority(index.byId.get(start)!)) start = parent;
    }
    frontier = parents;
  }
  return start;
}

/** Repeat shared destinations per branch so there are no crossing lines or unproven extra hops. */
export function pathTree(index: PathIndex, start: string, branch?: string) {
  const root: PathPoint = { node:index.byId.get(start)!, depth:0, row:0, children:[] };
  const points = [root];
  let limited = false;
  for (const parent of points) {
    const edges = index.next.get(parent.node.id) ?? [];
    const ancestors = new Set<string>();
    for (let p:PathPoint|undefined=parent; p; p=p.parent) ancestors.add(p.node.id);
    for (const edge of edges) {
      if (branch && parent === root && branch !== edge.id) continue;
      if (points.length >= MAX_NODES || parent.depth >= MAX_DEPTH) { limited = true; break; }
      if (ancestors.has(edge.target)) { limited = true; continue; }
      const point: PathPoint = { node:index.byId.get(edge.target)!, depth:parent.depth+1, row:0, edge, parent, children:[] };
      parent.children.push(point);
      points.push(point);
    }
  }
  let rows = 0;
  function arrange(point: PathPoint) {
    const children = point.children;
    for (const child of children) arrange(child);
    point.row = children.length ? (children[0].row + children[children.length-1].row)/2 : rows++;
  }
  arrange(root);
  return { points, rows, columns:points.at(-1)!.depth+1, limited };
}

export function placement(node: ResourceNode, byId: Map<string,ResourceNode>) {
  const parent = node.parentId && byId.get(node.parentId);
  const vpc = parent && parent.type === 'subnet' && parent.parentId ? byId.get(parent.parentId) : parent;
  if (vpc && vpc.type === 'vpc') return { kind:'vpc', label:vpc.name, id:vpc.id };
  const kind = scopeOf(node);
  return { kind, label:kind === 'global' ? '글로벌' : kind === 'regional' ? '리전 서비스' : '위치 미확인·복수 범위', id:kind };
}
