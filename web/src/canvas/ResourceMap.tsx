import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlowProvider } from '@xyflow/react';
import { ArrowLeft, Box, ChevronDown, ChevronRight, Grid2x2, Layers, Network, Search, Server, X } from 'lucide-react';
import { STATUS_LABEL, type ResourceGraph, type ResourceNode } from '@orrery/shared';
import { locale, uiText, useLanguage } from '../i18n';
import { useStore } from '../model/store';
import { EDGE_KIND_LABEL, TYPE_META } from '../model/types';
import { serviceAssignments, type Assignment } from '../model/services';
import { connections, groupIndex, matchesSource, sourceLabel, type Group, type GroupBy, type Source } from '../layout/resourceMap';
import { matchesResource } from '../model/resourceSearch';
import { Alerts, GroupDrawing } from './GroupDrawing';
import { paint } from './GroupModel';
import '../styles/resource-map.css';

export interface GroupPanelProps {
  groupPanel: HTMLDivElement | null;
  openFilters: () => void;
  closeFilters: () => void;
}

const format = (n:number) => n.toLocaleString(locale());
const dimensions = {service:Layers, vpc:Network, environment:Server};
const toggleLabel = (key:GroupBy) => ({service:uiText('서비스별'), vpc:uiText('VPC별'), environment:uiText('환경별')})[key];

function Reason({node,assignment,auto}:{node:ResourceNode; assignment:Assignment; auto:boolean}) {
  if (assignment.reason==='tag') return <span>Service = {assignment.service}</span>;
  if (!auto) return <span>{uiText('Service 태그 없음')}</span>;
  if (!assignment.paths.size) return <span>{assignment.reason==='alone'
    ? uiText('수집된 연결이 없어 분류를 보류했습니다.') : uiText('두 단계 안에 소속을 뒷받침할 연결이 없습니다.')}</span>;
  return <details className="group-proof">
    <summary>{sourceLabel(assignment.reason)} · {assignment.service ?? uiText`후보 ${assignment.paths.size}개`} · {uiText('근거 보기')}</summary>
    {[...assignment.paths].map(([service,steps])=><section key={service}>
      <b>{service}</b>
      <span>{node.name}</span>
      {steps.map(({node:next,edge},i)=><Fragment key={edge.id}>
        <small>{edge.source===(i===0?node:steps[i-1].node).id?'↓':'↑'} {uiText(EDGE_KIND_LABEL[edge.kind])}</small>
        <span>{next.name}</span>
      </Fragment>)}
    </section>)}
    <small>{uiText('화살표는 설정 방향입니다. 서비스별 대표 경로를 하나씩 표시합니다.')}</small>
  </details>;
}

export function ResourceMap({graph,modes,groupPanel,openFilters,closeFilters}:GroupPanelProps & {graph:ResourceGraph; modes:ReactNode}) {
  const language=useLanguage();
  const selectedId=useStore(s=>s.selectedId);
  const select=useStore(s=>s.select);
  const [by,setBy]=useState<GroupBy>('service');
  const [auto,setAuto]=useState(true);
  const [space,setSpace]=useState(false);
  const [showLinks,setShowLinks]=useState(true);
  const [groupId,setGroupId]=useState<string>();
  const [filter,setFilter]=useState<Source>();
  const [expanded,setExpanded]=useState<string>();
  const [query,setQuery]=useState('');
  const assignments=useMemo(()=>serviceAssignments(graph),[graph]);
  const index=useMemo(()=>groupIndex(graph.nodes,assignments,auto),[graph,assignments,auto]);
  const overview=useMemo(()=>index.overview(graph.nodes,by),[graph,by,index,language]);
  const selected=selectedId ? index.byId.get(selectedId) : undefined;
  const current=groupId==='other' ? overview.cards.find(g=>g.id==='other') : overview.groups.find(g=>g.id===groupId);
  const scope=current?.nodes ?? graph.nodes;
  const list=useMemo(()=>filter ? scope.filter(n=>matchesSource(n,assignments.get(n.id)!,filter,auto)) : scope,
    [scope,filter,assignments,auto]);
  const detail=!!filter || (!!current && current.id!=='other');
  const {groups,rows,adjacent,total,links,stats}=useMemo(()=>{
    const adjacent=new Map<string,string[]>();
    let rows:Group[], groups:Group[];
    if (selected) {
      for (const edge of graph.edges) {
        const out=edge.source===selected.id;
        if (!out && edge.target!==selected.id) continue;
        const id=out ? edge.target : edge.source;
        if (id===selected.id || !index.byId.has(id)) continue;
        const directions=adjacent.get(id) ?? [];
        directions.push((out?'→ ':'← ')+uiText(EDGE_KIND_LABEL[edge.kind]));
        adjacent.set(id,directions);
      }
      rows=index.divide([...adjacent.keys()].map(id=>index.byId.get(id)!),'type');
      groups=[index.summarize('center',selected.name,[selected],selected.type),...rows];
    } else if (detail) {
      groups=rows=index.divide(list,'type');
    } else {
      rows=current ? overview.extra : overview.groups;
      groups=current ? overview.extra : overview.cards;
    }
    return {groups,rows,adjacent,...connections(groups,graph.edges,selected?.id),stats:index.summarize('stats','',list)};
  },[graph,index,selected,detail,list,current,overview,language]);

  const types=!!selected || detail;
  const active=rows.find(g=>g.id===expanded);
  const q=query.trim().toLowerCase();
  const hits=q ? (selected ? rows.flatMap(g=>g.nodes) : list).filter(n=>matchesResource(n,q,[]) ||
    n.type.includes(q) || uiText(TYPE_META[n.type].label).toLowerCase().includes(q) ||
    (auto && assignments.get(n.id)?.service?.toLowerCase().includes(q))) : [];
  const heading=filter ? sourceLabel(filter) : current?.name;
  const GroupIcon=dimensions[by];

  function navigate(id?:string, source?:Source) {
    setGroupId(id);
    setFilter(source);
    setExpanded(undefined);
    setQuery('');
    select(undefined);
    closeFilters();
  }
  function back() {
    if (selected) {
      select(undefined);
      setExpanded(undefined);
      setQuery('');
    } else navigate(filter ? current?.id : undefined);
  }
  function pick(group:Group) {
    if (group.id==='center') return back();
    if (!group.type) return navigate(group.id);
    setQuery('');
    setExpanded(active===group ? undefined : group.id);
    if (window.matchMedia('(max-width: 820px)').matches) openFilters();
  }
  function asset(n:ResourceNode) {
    const a=assignments.get(n.id)!;
    const reason=auto || a.reason==='tag' ? sourceLabel(a.reason) : uiText('Service 태그 없음');
    const relation=adjacent.get(n.id);
    return <button key={n.id} type="button" className={`group-entry asset st-${n.status}`} title={n.name}
      onClick={()=>{setQuery('');setExpanded(undefined);select(n.id);closeFilters();}}>
      <i className="status-dot" title={uiText(STATUS_LABEL[n.status])}/>
      <span>{n.name}<small>{relation ? relation.join(', ') : uiText(TYPE_META[n.type].short)} · {reason}</small></span>
      <ChevronRight size={14}/>
    </button>;
  }
  const sources:Source[]=auto && current?.id==='held' ? ['many','weak','alone'] : ['tag','estimated','held'];
  const breakdown=sources.map(key=>({key,count:list.filter(n=>matchesSource(n,assignments.get(n.id)!,key,auto)).length})).filter(s=>s.count);
  const rail=<aside id="resource-filters" className="rail resource-rail" aria-label={uiText('자원 검색')}>
    <div className="rail-mobile-head"><strong>{uiText('검색·필터')}</strong>
      <button type="button" className="icon-btn" onClick={closeFilters} aria-label={uiText('필터 닫기')}><X size={18}/></button>
    </div>
    {(selected || heading) && <button className="group-back" type="button" onClick={back}>
      <ArrowLeft size={15}/>{selected ? heading || uiText('전체 그룹') : filter && current ? current.name : uiText('전체 그룹')}
    </button>}
    <strong className="group-heading">{selected?.name || heading || uiText('자원 지도')}</strong>
    {selected ? <Reason key={selected.id} node={selected} assignment={assignments.get(selected.id)!} auto={auto}/> :
      <div className="group-stats tnum">
        <span>{heading ? uiText('자원') : uiText('전체 자원')}<b>{format(list.length)}</b></span>
        <span>{heading ? uiText('내부 연결') : uiText('연결')}<b>{format(total)}</b></span>
        <button type="button" aria-label={uiText('위험·경고')+' '+stats.alerts} aria-pressed={filter==='alerts'} disabled={!stats.alerts && filter!=='alerts'}
          onClick={()=>navigate(current?.id,filter==='alerts'?undefined:'alerts')}>
          {uiText('위험·경고')}<b>{stats.alerts ? <Alerts count={stats.alerts}/> : 0}</b>
        </button>
      </div>}
    <label className="search">
      <Search size={14} aria-hidden/>
      <input type="search" placeholder={uiText('그룹 또는 자원 검색')} value={query} onChange={e=>setQuery(e.target.value)} aria-label={uiText('자원 검색')}/>
      {query && <button type="button" className="search-clear" onClick={()=>setQuery('')} aria-label={uiText('검색 지우기')}><X size={13}/></button>}
    </label>
    {by==='service' && !selected && !filter && !q && breakdown.length>0 && <section className="group-breakdown">
      <div className="rail-section-head">
        <span>{detail ? uiText('자원 유형') : uiText('서비스 분류')}</span>
        <span>{detail ? uiText`유형 ${rows.length}개` : uiText`서비스 ${rows.filter(g=>g.id!=='held').length}개`}</span>
      </div>
      <div className="group-distribution">{breakdown.map(({key,count})=><i key={key} className={key} style={{flex:count}}/>)}</div>
      {breakdown.map(({key,count})=><button key={key} type="button" className="group-entry"
        onClick={()=>key==='held'?navigate('held'):navigate(current?.id,key)}>
        <i className={key}/><span>{key==='held' && !auto ? uiText('Service 태그 없음') : sourceLabel(key)}</span>
        <b>{format(count)}</b><ChevronRight size={13}/>
      </button>)}
      <details><summary>{uiText('분류 기준')}</summary>
        <p>{uiText('Service 태그를 우선합니다. 태그가 없으면 최대 두 단계의 연결에서 서비스가 하나만 확인될 때 추정합니다. 후보가 여럿이거나 근거가 부족하면 보류합니다. AWS 태그는 변경되지 않습니다.')}</p>
      </details>
    </section>}
    <div className="group-list" key={JSON.stringify([by,current?.id,filter,selected?.id,active?.id,q])}>
      {q ? <strong>{uiText('검색 결과')}</strong> : selected ?
        <strong>{active?.name ?? uiText('직접 연결')} · {active?.nodes.length ?? adjacent.size}</strong> :
        types && active ? <button type="button" className="group-back" onClick={()=>setExpanded(undefined)}><ArrowLeft size={14}/>{uiText('모든 유형')}</button> : null}
      {(!selected || q) && rows.filter(g=>q ? g.name.toLowerCase().includes(q) : !active || g===active).map(g=>
        <button key={g.id} type="button" className="group-entry" onClick={()=>pick(g)} title={g.name} aria-expanded={g.type ? active===g : undefined}>
          {g.type ? <i style={{background:paint[g.nodes[0].category]}}/> : <GroupIcon size={15}/>}
          <span>{g.type ? uiText(TYPE_META[g.type].label) : g.name}</span><Alerts count={g.alerts}/><b>{format(g.nodes.length)}</b>
          {g===active?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
        </button>)}
      {q ? hits.map(asset) : (active?.nodes ?? (selected ? rows.flatMap(g=>g.nodes) : [])).map(asset)}
      {q && !hits.length && !rows.some(g=>g.name.toLowerCase().includes(q)) && <p>{uiText('검색 결과가 없습니다.')}</p>}
      {!q && selected && !adjacent.size && <p>{uiText('수집된 직접 연결이 없습니다.')}</p>}
    </div>
  </aside>;

  return <>
    {groupPanel && createPortal(rail,groupPanel)}
    <div className="path-bar group-bar">
      {modes}
      <div className="map-modes projection" role="group" aria-label={uiText('표시 방식')}>
        <button type="button" onClick={()=>setSpace(false)} aria-pressed={!space}><Grid2x2 size={15}/>2D</button>
        <button type="button" onClick={()=>setSpace(true)} aria-pressed={space}><Box size={15}/>3D</button>
      </div>
      <div className="map-modes grouping" role="group" aria-label={uiText('그룹 기준')}>
        {(Object.keys(dimensions) as GroupBy[]).map(key=>{
          const Icon=dimensions[key];
          return <button type="button" key={key} aria-pressed={by===key} onClick={()=>{if (by!==key) {setBy(key);navigate();}}}>
            <Icon size={15}/>{toggleLabel(key)}
          </button>;
        })}
      </div>
      <div className="group-switches">
        {by==='service' && <button type="button" aria-pressed={auto} onClick={()=>{setAuto(!auto);navigate(current?.id);}}>
          {uiText('연결 기반 자동 분류')}<i/>
        </button>}
        <button type="button" aria-pressed={showLinks} onClick={()=>setShowLinks(!showLinks)}>{uiText('연결선')}<i/></button>
      </div>
    </div>
    {(selected || heading) && <div className="group-crumb">
      <button type="button" onClick={()=>navigate()}><ArrowLeft size={14}/>{uiText('전체 그룹')}</button>
      {current && <><ChevronRight size={13}/><button type="button" onClick={()=>navigate(current.id)}>{current.name}</button></>}
      {filter && <><ChevronRight size={13}/><button type="button" onClick={()=>navigate(current?.id,filter)}>{sourceLabel(filter)}</button></>}
      {selected && <><ChevronRight size={13}/><b>{selected.name}</b></>}
      {!selected && <b>{format(list.length)}</b>}
    </div>}
    {groups.length ? <ReactFlowProvider key={JSON.stringify([by,current?.id,filter,selected?.id])}>
      <GroupDrawing groups={groups} links={links} showLinks={showLinks} active={active?.id} service={auto && by==='service'} space={space} pick={pick}/>
    </ReactFlowProvider> : <div className="path-empty">{uiText('표시할 자원이 없습니다')}</div>}
  </>;
}
