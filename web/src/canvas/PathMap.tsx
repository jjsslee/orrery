import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Minus, Plus, Shield, TriangleAlert } from 'lucide-react';
import type { ResourceEdge, ResourceGraph, ResourceNode } from '@orrery/shared';
import { uiText, useLanguage } from '../i18n';
import { useStore } from '../model/store';
import { EDGE_KIND_LABEL, TYPE_META } from '../model/types';
import { securityRows } from '../model/security';
import { pathIndex, pathTree, placement, startFor, type PathPoint } from '../layout/paths';
import { TypeBadge } from '../components/TypeIcon';
import { StatusDot } from '../components/StatusDot';
import { IsoResource } from './IsoResource';

const STEP = 284;
const cx = (point:PathPoint) => 130 + point.depth * STEP;
const short = (s:string) => s.length > 12 ? s.slice(0,11)+'…' : s;
function edgeLabel(edge:ResourceEdge) {
  if (edge.props?.pathPattern) return edge.props.pathPattern === '(기본 경로)' ? uiText('(기본 경로)') : String(edge.props.pathPattern);
  if (edge.kind === 'references') return uiText('참조');
  if (edge.kind === 'targets' && edge.label) return edge.label.split(' · ')[0];
  return uiText(EDGE_KIND_LABEL[edge.kind]);
}

interface Pin { id:string; text:string; hint:string; warning:boolean; policy?:string }
function securityPins(graph:ResourceGraph) {
  const pins = new Map<string,Pin[]>();
  const attached = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (!['attached','assumes','references','encrypts'].includes(e.kind)) continue;
    const from = e.kind === 'encrypts' ? e.target : e.source;
    const to = e.kind === 'encrypts' ? e.source : e.target;
    const owners = attached.get(to) ?? new Set();
    owners.add(from);
    attached.set(to,owners);
  }
  function add(owner:string,pin:Pin) {
    const list = pins.get(owner) ?? [];
    if (!list.some(p=>p.id===pin.id)) list.push(pin);
    pins.set(owner,list);
  }
  for (const row of securityRows(graph)) {
    const {node,state,summary,reason} = row;
    const warning = state==='gap' || state==='review';
    if (row.group==='WAF 연결') {
      const stage = row.stage ? ' · '+row.stage : '';
      if (row.policies?.length) {
        for (const acl of row.policies) add(node.id,{id:acl.id+stage,policy:acl.id,text:'WAF'+stage,hint:acl.name+stage,warning:false});
      } else if (state!=='observed' || node.props.WAF || node.wafStages?.some(s=>s.name===row.stage && s.webAclArn)) {
        add(node.id,{id:summary+stage,text:summary+stage,hint:reason+stage,warning});
      }
    } else if (node.category === 'security' && node.type!=='waf-acl') {
      for (const owner of attached.get(node.id) ?? []) {
        add(owner,{id:node.id,text:warning ? summary : uiText(TYPE_META[node.type].short),hint:node.name+' · '+summary,warning});
      }
    } else if (row.group==='데이터') add(node.id,{id:node.id+summary,text:summary,hint:reason,warning});
  }
  for (const list of pins.values()) list.sort((a,b)=>Number(b.warning)-Number(a.warning) || Number(!!b.policy)-Number(!!a.policy));
  return pins;
}

export function PathMap({space,modes,openPolicy}:{space:boolean;modes:ReactNode;openPolicy:(id:string)=>void}) {
  const language = useLanguage();
  const graph = useStore(s=>s.graph)!;
  const selected = useStore(s=>s.selectedId);
  const locate = useStore(s=>s.locateRequest);
  const overlays = useStore(s=>s.overlays);
  const categories = useStore(s=>s.categories);
  const hiddenTypes = useStore(s=>s.hiddenTypes);
  const query = useStore(s=>s.query);
  const statusFilter = useStore(s=>s.statusFilter);
  const tagFilters = useStore(s=>s.tagFilters);
  const tagNeighbors = useStore(s=>s.tagNeighbors);
  const {select,resetFilters,setMapMode} = useStore.getState();
  const [root,setRoot] = useState('');
  const [branch,setBranch] = useState('');
  const [security,setSecurity] = useState(true);
  const [manualZoom,setZoom] = useState<number>();
  const [fit,setFit] = useState(100);
  const zoom = manualZoom ?? fit;
  const viewport = useRef<HTMLDivElement>(null);
  const index = useMemo(()=>pathIndex({graph,selectedId:selected,overlays,categories,hiddenTypes,query,statusFilter,tagFilters,tagNeighbors,expanded:new Set()}),
    [graph,selected,overlays,categories,hiddenTypes,query,statusFilter,tagFilters,tagNeighbors]);
  const pins = useMemo(()=>securityPins(graph),[graph,language]);
  const { choices, next, byId } = index;
  const first = choices[0];
  const start = choices.some(n=>n.id===root) ? root : first?.id ?? '';
  const branches = next.get(start) ?? [];
  const filter = branches.some(edge=>edge.id===branch) ? branch : '';
  const tree = useMemo(()=>start ? pathTree(index,start,filter) : undefined,[index,start,filter]);

  // Selections from another screen or the inspector can be outside the current branch.
  useEffect(()=>{
    if (!selected || !tree || !byId.has(selected)) return;
    if (!tree.points.some(p=>p.node.id===selected || (security && pins.get(p.node.id)?.slice(0,2).some(pin=>pin.id===selected)))) {
      const upstream = startFor(index,selected);
      setBranch('');
      setRoot(pathTree(index,upstream).points.some(p=>p.node.id===selected) ? upstream : selected);
      return;
    }
    const frame = requestAnimationFrame(()=>viewport.current?.querySelector('.path-item [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[selected,tree,space,locate,byId,index,security,pins]);
  const choose = (id:string) => { select(undefined); setRoot(id); setBranch(''); viewport.current?.scrollTo(0,0); };
  const rowH = space ? 208 : 156;
  const cy = (point:PathPoint) => point.row * rowH + (space ? 90 : 92);
  const width = (tree?.columns ?? 1)*STEP - 24;
  const height = (tree?.rows ?? 1)*rowH + (space ? 8 : 38);
  useEffect(()=>{
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry])=>{
      const scale = Math.min(entry.contentRect.width/width,entry.contentRect.height/height,1);
      setFit(Math.max(85,Math.floor(scale*100)));
    });
    observer.observe(viewport.current);
    return ()=>observer.disconnect();
  },[width,height,!!tree]);
  const name = (n:ResourceNode) => n.name + ' · ' + uiText(TYPE_META[n.type].short);
  const connector = (point:PathPoint,i:number) => {
    const e = point.edge!;
    const parent = point.parent!;
    const x = cx(parent) + (space ? 46 : 94), to = cx(point) - (space ? 50 : 97);
    const y = cy(parent), bottom = cy(point), turn = Math.sign(bottom-y);
    const elbow = x+14;
    const d = turn === 0 ? `M${x} ${y}H${to}` :
      `M${x} ${y}H${elbow-10}q10 0 10 ${10*turn}V${bottom-10*turn}q0 ${10*turn} 10 ${10*turn}H${to}`;
    const text = edgeLabel(e);
    return <g key={i} className={`path-edge ${e.kind==='references'?'reference':''} ${e.status?'st-'+e.status:''}`}>
      <title>{e.label || text}</title>
      <path d={d}/><path d={`M${to-7} ${bottom-4}l7 4 -7 4`}/>
      <text x={(elbow+to)/2} y={bottom+(turn>0?23:-12)}>{short(text)}</text>
    </g>;
  };
  const resource = (point:PathPoint,i:number) => {
    const n = point.node, position = placement(n,byId);
    const badges = pins.get(n.id) ?? [];
    const missing = index.ghosts.has(n.id);
    const show = () => select(n.id===selected ? undefined : n.id);
    return <div key={i} className={`path-item cat-${n.category}`} style={{left:cx(point),top:cy(point)}}>
      {space && <div className={`path-scope ${position.kind}`}><span>{position.kind==='vpc' ? 'VPC · '+position.label : uiText(position.label)}</span></div>}
      <button type="button" className="path-card" data-type={n.type} title={name(n)} aria-pressed={selected===n.id} onClick={show}>
        {space ? <IsoResource node={n}/> : <TypeBadge type={n.type}/>}
        <span className="path-name"><small>{uiText(TYPE_META[n.type].short)}{missing && ' · '+uiText('숨김')}</small><b>{n.name}</b></span>
        <StatusDot status={n.status} label={n.statusLabel}/>
      </button>
      {security && badges.length>0 && <div className="path-pins">
        {badges.slice(0,2).map(pin=><button key={pin.id} type="button" className={pin.warning?'warn':''}
          title={pin.hint} aria-pressed={!pin.policy && byId.has(pin.id) ? selected===pin.id : undefined}
          onClick={()=>pin.policy ? openPolicy(pin.policy) : select(byId.has(pin.id)?pin.id:n.id)}>
          {pin.warning ? <TriangleAlert size={12}/> : <Shield size={12}/>}<span>{pin.text}</span></button>)}
        {badges.length>2 && <button type="button" onClick={show} title={badges.slice(2).map(b=>b.hint).join('\n')}>+{badges.length-2}</button>}
      </div>}
    </div>;
  };

  return <>
    <div className="path-bar">
      {modes}
      {tree && <><select aria-label={uiText('시작 자원')} value={start} onChange={e=>choose(e.target.value)}>
        {choices.map(n=><option key={n.id} value={n.id}>{name(n)}</option>)}
      </select>
      {branches.length>1 && <select aria-label={uiText('경로 선택')} value={filter} onChange={e=>{select(undefined);setBranch(e.target.value);viewport.current?.scrollTo(0,0);}}>
        <option value="">{uiText('전체 경로')} · {branches.length}</option>
        {branches.map(e=><option key={e.id} value={e.id}>{edgeLabel(e)} → {byId.get(e.target)?.name}</option>)}
      </select>}
      <button type="button" className="btn path-security" aria-pressed={security} onClick={()=>setSecurity(!security)}><Shield size={14}/>{uiText('보안 표시')}</button></>}
    </div>
    {tree ? <>
      <div ref={viewport} className="path-viewport">
        <div className={`path-drawing ${space?'iso':'flat'}`} style={{width,height,zoom:zoom/100}}>
          {!space && Array.from({length:tree.columns},(_,d)=>{
            const types = new Set(tree.points.filter(p=>p.depth===d).map(p=>p.node.category));
            const heading = !d ? uiText('시작 자원') : d===1 && byId.get(start)?.type==='cloudfront' ? uiText('오리진')
              : types.size===1 && types.has('compute') ? uiText('컴퓨팅') : [...types].every(c=>c==='database'||c==='storage') ? uiText('데이터') : uiText`${d}단계`;
            return <span className="path-column" key={d} style={{left:d*STEP}}>{heading}</span>;
          })}
          <svg width={width} height={height} className="path-lines">{tree.points.map((p,i)=>p.parent && connector(p,i))}</svg>
          {tree.points.map(resource)}
        </div>
      </div>
      <footer className="path-footer">
        <span><i/>{uiText('구성 경로')}<i className="dotted"/>{uiText('설정 참조')}</span>
        <span>{uiText('실제 통신 여부는 확인하지 않습니다.')}</span>
        {tree.limited && <button className="link-btn" type="button" onClick={()=>setMapMode('full')}>{uiText('일부 경로 생략 · 전체 지도')}<ArrowRight size={13}/></button>}
        <div>
          <button type="button" className="icon-btn" aria-label={uiText('축소')} disabled={zoom<=70} onClick={()=>setZoom(Math.max(70,zoom-10))}><Minus size={15}/></button>
          <button type="button" onClick={()=>setZoom(undefined)} title={uiText('화면에 맞추기')}>{zoom}%</button>
          <button type="button" className="icon-btn" aria-label={uiText('확대')} disabled={zoom>=160} onClick={()=>setZoom(Math.min(160,zoom+10))}><Plus size={15}/></button>
        </div>
      </footer>
    </> : <div className="path-empty">{uiText('표시할 자원이 없습니다')}<button type="button" className="btn" onClick={resetFilters}>{uiText('필터 초기화')}</button></div>}
  </>;
}
