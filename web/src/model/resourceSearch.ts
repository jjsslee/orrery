import type { ResourceNode, Status } from '@orrery/shared';
import { matchesTags, type TagFilter } from './tags';

export function matchesResource(n: ResourceNode, q: string, tags: TagFilter[], status?: Status): boolean {
  if (status && status !== n.status) return false;
  if (!matchesTags(n, tags)) return false;
  if (!q) return true;
  if (n.name.toLowerCase().includes(q) || n.nativeId.toLowerCase().includes(q) || n.arn?.toLowerCase().includes(q)) return true;
  for (const v of Object.values(n.props)) if (typeof v === 'string' && v.toLowerCase().includes(q)) return true;
  if (n.tags) for (const [k, v] of Object.entries(n.tags)) if (k.toLowerCase().includes(q) || v.toLowerCase().includes(q)) return true;
  return false;
}
