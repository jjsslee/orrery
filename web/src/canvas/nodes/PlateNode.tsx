import { memo } from 'react';
import { uiText, useLanguage } from '../../i18n';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import type { Category, ResourceNode as RNode } from '@orrery/shared';
import { NetworkBadges } from '../../components/NetworkBadges';
import type { NetworkInfo } from '../../model/network';
import { TypeIcon } from '../../components/TypeIcon';
import { CATEGORY_ORDER } from '../../model/types';
import { Layers } from 'lucide-react';

export type PlateNodeData = { node?: RNode; network?: NetworkInfo; lane?: { category: Category; label: string }; dim: boolean; depth: number; count: number };
export type PlateNodeType = Node<PlateNodeData, 'plate'>;

function PlateNodeImpl({ data }: NodeProps<PlateNodeType>) {
  useLanguage();
  const { node, lane, dim, count } = data;
  const kind = lane ? 'lane' : node?.type ?? 'vpc';
  const title = lane ? uiText(lane.label) : node?.name ?? '';
  const sub = lane
    ? null
    : node?.type === 'vpc'
      ? String(node.props['CIDR'] ?? '')
      : String(node?.props['CIDR'] ?? '');
  const laneIndex = lane ? CATEGORY_ORDER.indexOf(lane.category) : -1;
  return (
    <div className={`plate plate-${kind} ${dim ? 'dim' : ''} ${lane ? `cat-${lane.category}` : ''}`} style={{ '--lane': laneIndex } as React.CSSProperties}>
      <Handle type="target" position={Position.Left} className="rf-handle" isConnectable={false} />
      <div className="plate-head">
        <span className="plate-icon">{lane ? <Layers size={14} strokeWidth={1.75} aria-hidden /> : node ? <TypeIcon type={node.type} size={14} /> : null}</span>
        <span className="plate-title" title={node?.az ? `${title} · ${node.az}` : title}>{title}</span>
        {sub && <span className="plate-sub">{sub}</span>}
        {data.network && <NetworkBadges info={data.network} zoneOnly/>}
        <span className="plate-count tnum">{count}</span>
      </div>
      <Handle type="source" position={Position.Right} className="rf-handle" isConnectable={false} />
    </div>
  );
}

export const PlateNode = memo(PlateNodeImpl);
