import type { Category, ResourceEdge, ResourceNode, ResourceType } from '@orrery/shared';
import { uiText } from '../i18n';
import { CATEGORY_ORDER, TYPE_META } from '../model/types';
import type { Assignment } from '../model/services';
import { placement } from './paths';

export type GroupBy = 'service' | 'vpc' | 'environment';
export type Source = Assignment['reason'] | 'estimated' | 'held' | 'alerts';
export interface Group {
  id: string;
  name: string;
  nodes: ResourceNode[];
  counts: Record<Category,number>;
  alerts: number;
  tagged: number;
  estimated: number;
  type?: ResourceType;
}

export const flagged = (n: ResourceNode) => n.status === 'critical' || n.status === 'warning';
export function sourceLabel(key: Source) {
  return {
    tag: uiText('Service 태그'), direct: uiText('직접 연결로 추정'), via: uiText('2단계 연결로 추정'),
    many: uiText('복수 후보'), weak: uiText('근거 부족'), alone: uiText('연결 없음'),
    estimated: uiText('연결로 추정'), held: uiText('분류 보류'), alerts: uiText('위험·경고'),
  }[key];
}
export function matchesSource(n: ResourceNode, assignment: Assignment, key: Source, auto: boolean) {
  if (key === 'alerts') return flagged(n);
  if (key === 'estimated') return auto && assignment.reason !== 'tag' && !!assignment.service;
  if (key === 'held') return !assignment.service || (!auto && assignment.reason !== 'tag');
  return assignment.reason === key;
}

function environment(n: ResourceNode) {
  const values = new Set<string>();
  for (const [key,value] of Object.entries(n.tags ?? {})) {
    if (!/^(env|environment|phase|stage)$/i.test(key) || !value.trim()) continue;
    const env = value.trim().toLowerCase();
    values.add(env === 'staging' ? 'stg' : env);
  }
  if (values.size > 1) return { id:'mixed', name:uiText('환경 태그 불일치') };
  const env = [...values][0];
  return { id:'env:'+(env ?? ''), name:env?.toUpperCase() || uiText('환경 태그 없음') };
}

function location(n: ResourceNode, byId: Map<string,ResourceNode>) {
  if (n.type==='vpc') return { id:'vpc:'+n.id, name:n.name };
  const {kind,id,label}=placement(n,byId);
  return kind==='vpc' ? { id:'vpc:'+id, name:label } : { id, name:uiText(label) };
}

export function groupIndex(nodes: ResourceNode[], assignments: Map<string,Assignment>, auto: boolean) {
  const byId = new Map(nodes.map(n=>[n.id,n]));
  function summarize(id: string, name: string, list: ResourceNode[], type?: ResourceType): Group {
    const counts = Object.fromEntries(CATEGORY_ORDER.map(k=>[k,0])) as Record<Category,number>;
    let tagged=0, estimated=0, alerts=0;
    for (const n of list) {
      counts[n.category]++;
      const a = assignments.get(n.id)!;
      if (a.reason === 'tag') tagged++;
      else if (auto && a.service) estimated++;
      if (flagged(n)) alerts++;
    }
    return { id, name, nodes:list, counts, tagged, estimated, alerts, type };
  }
  function key(n: ResourceNode, by: GroupBy | 'type') {
    if (by === 'type') return { id:n.type, name:uiText(TYPE_META[n.type].short) };
    if (by === 'vpc') return location(n,byId);
    if (by === 'environment') return environment(n);
    const a = assignments.get(n.id)!;
    const service = auto || a.reason === 'tag' ? a.service : undefined;
    return service ? { id:'service:'+service, name:service }
      : { id:'held', name:auto ? uiText('분류 보류') : uiText('Service 태그 없음') };
  }
  function divide(list: ResourceNode[], by: GroupBy | 'type') {
    const groups = new Map<string,{name:string; nodes:ResourceNode[]}>();
    for (const n of list) {
      const {id,name} = key(n,by);
      const group = groups.get(id) ?? { name, nodes:[] };
      group.nodes.push(n);
      groups.set(id,group);
    }
    return Array.from(groups, ([id,g])=>summarize(id,g.name,g.nodes,by==='type' ? g.nodes[0].type : undefined))
      .sort((a,b)=>Number(a.id==='held')-Number(b.id==='held') || b.nodes.length-a.nodes.length || a.id.localeCompare(b.id));
  }
  function overview(list: ResourceNode[], by: GroupBy) {
    const groups = divide(list,by);
    const regular = groups.filter(g=>g.id!=='held');
    const extra = regular.length > 9 ? regular.slice(8) : [];
    if (!extra.length) return { groups, extra, cards:groups };
    const other = summarize('other',uiText`그 외 ${extra.length}개 그룹`,extra.flatMap(g=>g.nodes));
    return { groups, extra, cards:[...regular.slice(0,8),other,...groups.filter(g=>g.id==='held')] };
  }
  return { byId, summarize, key, divide, overview };
}

export interface Link { a:number; b:number; count:number }
export function connections(groups: Group[], edges: ResourceEdge[], center?: string) {
  const owner = new Map<string,number>();
  groups.forEach((group,i)=>group.nodes.forEach(node=>owner.set(node.id,i)));
  const pairs = new Map<string,Link>();
  let total = 0;
  for (const e of edges) {
    if (center && center !== e.source && center !== e.target) continue;
    const from=owner.get(e.source), to=owner.get(e.target);
    if (from==null || to==null) continue;
    total++;
    if (from===to) continue;
    const a=Math.min(from,to), b=Math.max(from,to);
    const key=a+':'+b;
    const pair=pairs.get(key) ?? {a,b,count:0};
    pair.count++;
    pairs.set(key,pair);
  }
  return { total, links:[...pairs.values()] };
}

export function mapPositions(n:number, radial:boolean, compact:boolean, links:Link[] = []) {
  if (!n) return {width:1,height:1,points:[]};
  const rows=Math.ceil(n/(compact ? 2 : Math.ceil(Math.sqrt(n*1.3))));
  const columns=Math.ceil(n/rows);
  const width=columns*298+12, height=rows*226+16;
  if (radial && !compact && n>=3 && n<=10) {
    const w=n>8?1360:1160, h=n===10?1040:n>7?920:n>5?820:730;
    const points=Array.from({length:n},(_,i)=>{
      const angle=(i-1)*2*Math.PI/(n-1)+(n%2 ? 0 : Math.PI/2);
      return i===0 ? {x:w/2,y:h/2} : {x:w/2+(w/2-155)*Math.cos(angle),y:h/2+(h/2-122)*Math.sin(angle)};
    });
    return {width:w,height:h,points};
  }
  const points:{x:number;y:number}[]=[];
  // Balance the outer rows around the middle, e.g. 10 groups use 3 / 4 / 3.
  for (let row=0;row<rows;row++) {
    const count=Math.round((row+1)*n/rows)-points.length;
    for(let col=0;col<count;col++) points.push({x:width/2+(col-(count-1)/2)*298,y:121+row*226});
  }
  // Keep the list sorted by size. On the canvas, swap only the coordinates
  // of groups when that shortens the connections between them.
  if (!radial && !compact && n<=60 && links.length) {
    const weighted=links.map(l=>({...l,weight:1+Math.log2(l.count)}));
    const cost=()=>weighted.reduce((sum,{a,b,weight})=>sum+weight*(
      ((points[a].x-points[b].x)/298)**2+((points[a].y-points[b].y)/226)**2),0);
    let best=cost();
    for(let pass=0;pass<3;pass++) {
      const start=best;
      for(let i=0;i<n;i++) for(let j=i+1;j<n;j++) {
        [points[i],points[j]]=[points[j],points[i]];
        const next=cost();
        if (next<best) best=next;
        else [points[i],points[j]]=[points[j],points[i]];
      }
      if (start===best) break;
    }
  }
  return {width,height,points};
}
