import { useLayoutEffect, useMemo, useState } from 'react';
import { Background, ReactFlow, ViewportPortal, useReactFlow, useStore as useFlowStore } from '@xyflow/react';
import { CATEGORY_LABEL } from '@orrery/shared';
import { Minus, Plus, TriangleAlert } from 'lucide-react';
import { TypeIcon } from '../components/TypeIcon';
import { locale, uiText } from '../i18n';
import { mapPositions, type Group, type Link } from '../layout/resourceMap';
import { CATEGORY_ORDER, TYPE_META } from '../model/types';
import { GroupModel, paint } from './GroupModel';

const format = (n:number) => n.toLocaleString(locale());

export function Alerts({count}:{count:number}) {
  return count ? <span className="group-alert" title={uiText('위험·경고')}>
    <TriangleAlert size={15} aria-hidden/><span className="sr-only">{uiText('위험·경고')}</span>{count}
  </span> : null;
}

function Card({g, space, service}:{g:Group; space:boolean; service:boolean}) {
  const center = g.id === 'center';
  const count = !center && <b>{format(g.nodes.length)}</b>;
  const alerts = <Alerts count={g.alerts}/>;
  const name = <strong className={g.name.length>19?'long':undefined}>{g.name}</strong>;
  const origin = service && !g.type && g.id !== 'held' &&
    <span className="group-origin">{uiText`태그 ${format(g.tagged)}`} <em>{uiText`+ 추정 ${format(g.estimated)}`}</em></span>;
  if (space) return <>
    <GroupModel group={g} center={center}/>
    <span className="group-caption">{name}{count}{alerts}</span>{origin}
  </>;
  if (g.type) return <>
    <TypeIcon type={g.type} size={27}/>
    <span className="group-kind">{name}<small>{center ? uiText(TYPE_META[g.type].label) :
      CATEGORY_ORDER.filter(c=>g.counts[c]).map(c=>uiText(CATEGORY_LABEL[c])).join(' · ')}</small></span>
    {count}{alerts}
  </>;
  return <>
    <span className="group-line">{name}{count}</span>
    <span className="group-distribution">{CATEGORY_ORDER.filter(c=>g.counts[c]).map(c=>
      <i key={c} style={{background:paint[c],flex:g.counts[c]}} title={`${uiText(CATEGORY_LABEL[c])} ${g.counts[c]}`}/>)}</span>
    <span className="group-line">{origin || <span>{uiText`유형 ${new Set(g.nodes.map(n=>n.type)).size}개`}</span>}{alerts}</span>
  </>;
}

interface DrawingProps {
  groups: Group[];
  links: Link[];
  showLinks: boolean;
  service: boolean;
  space: boolean;
  active?: string;
  pick: (g:Group) => void;
}

type Point = {x:number; y:number};
function wire(a:Point, b:Point, radial:boolean) {
  const dx=b.x-a.x, dy=b.y-a.y;
  const far=Math.abs(dx)>355 || Math.abs(dy)>245;
  const bendX = radial ? 0 : dx===0 ? (far ? 150 : 46) : Math.abs(dx)===298 && dy ? Math.sign(dx*dy)*47 : 0;
  const bendY = radial || dy ? 0 : far ? (a.y<148 ? -102 : 106) : -28;
  const x=(a.x+b.x)/2+bendX, y=(a.y+b.y)/2+bendY;
  return { far, x, y, path:`M${a.x} ${a.y}Q${x+bendX} ${y+bendY} ${b.x} ${b.y}` };
}

export function GroupDrawing({groups,links,showLinks,service,space,active,pick}:DrawingProps) {
  const flow = useReactFlow();
  const w = useFlowStore(s=>s.width);
  const h = useFlowStore(s=>s.height);
  const zoom = useFlowStore(s=>Math.round(s.transform[2]*100));
  const [hover,setHover] = useState<number>();
  const radial = groups[0]?.id === 'center';
  const compact = w<630;
  const {points,width,height}=useMemo(()=>mapPositions(groups.length,radial,compact,links),[groups.length,radial,compact,links]);
  const fit = Math.max(.04, Math.min(w/width,h/height,1.15));
  // Reframe on navigation and resize only. Both projections use identical coordinates.
  useLayoutEffect(()=>{
    if (!w || !h || !flow.viewportInitialized) return;
    const scale = compact ? Math.min(w/width,1) : Math.max(fit, .48);
    void flow.setViewport({x:(w-width*scale)/2,y:Math.max(0,(h-height*scale)/2),zoom:scale});
  },[flow,w,h,width,height,compact,fit]);

  const focus = hover ?? groups.findIndex(g=>g.id===active);
  const related = new Set([focus]);
  for (const {a,b} of links) {
    if (a===focus) related.add(b);
    if (b===focus) related.add(a);
  }
  return <>
    <div className="path-viewport">
      <ReactFlow minZoom={.04} maxZoom={2.2} deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}>
        <Background gap={24} size={1.1} color="var(--line-strong)"/>
        <ViewportPortal>
          <div className={`path-drawing group-drawing ${space?'isometric':'planar'}`} style={{width,height}}>
            <svg aria-hidden width={width} height={height}>
              {showLinks && links.map(({a,b,count})=>{
                const {path,x,y,far}=wire(points[a],points[b],radial);
                const loose = [groups[a],groups[b]].some(g=>g.id==='other'||g.id==='held');
                const hot = a===focus || b===focus;
                const label = hot || radial || (!far && !loose && count>=4 && groups.length<=16);
                return <g key={a+':'+b} opacity={hot ? 1 : focus>=0 ? .15 : loose ? .4 : .8}>
                  <path d={path} fill="none" stroke={hot?'var(--group-accent)':'var(--ink-3)'}
                    strokeWidth={(hot?2:1.3)+Math.log2(count)*.2} strokeDasharray={loose?'5 6':undefined}/>
                  {label && <text x={x} y={y+5} textAnchor="middle">{count}</text>}
                </g>;
              })}
            </svg>
            {groups.map((g,i)=>{
              const {x,y}=points[i];
              const title=[g.name,...CATEGORY_ORDER.filter(c=>g.counts[c]).map(c=>`${uiText(CATEGORY_LABEL[c])} ${g.counts[c]}`)].join(' · ');
              const dim = showLinks && links.length && focus>=0 && !related.has(i);
              return <button type="button" key={g.id} title={title}
                className={`group-node nopan ${g.type?'kind':''} ${g.id==='center' || i===focus ? 'current':''}`}
                style={{left:x,top:y,opacity:dim ? .48 : 1,borderLeftColor:g.type?paint[g.nodes[0].category]:undefined}}
                onMouseEnter={()=>setHover(i)} onMouseLeave={()=>setHover(undefined)} onBlur={()=>setHover(undefined)}
                onFocus={e=>{
                  if (!e.currentTarget.matches(':focus-visible')) return;
                  setHover(i);
                  const p=flow.getViewport(), sx=p.x+x*p.zoom, sy=p.y+y*p.zoom;
                  if (sx<80 || sx>w-80 || sy<60 || sy>h-60) void flow.setCenter(x,y,{zoom:p.zoom});
                }}
                onClick={()=>{setHover(undefined); pick(g);}}>
                <Card g={g} space={space} service={service}/>
              </button>;
            })}
          </div>
        </ViewportPortal>
      </ReactFlow>
    </div>
    <footer className="path-footer group-footer">
      <span>{CATEGORY_ORDER.map(c=><span key={c}><i style={{background:paint[c]}}/>{uiText(CATEGORY_LABEL[c])}</span>)}</span>
      <div>
        <button type="button" className="icon-btn" aria-label={uiText('축소')} disabled={zoom<=4} onClick={()=>void flow.zoomOut()}><Minus size={15}/></button>
        <button type="button" title={uiText('화면에 맞추기')} onClick={()=>void flow.setViewport({x:(w-width*fit)/2,y:(h-height*fit)/2,zoom:fit})}>{zoom}%</button>
        <button type="button" className="icon-btn" aria-label={uiText('확대')} disabled={zoom>=220} onClick={()=>void flow.zoomIn()}><Plus size={15}/></button>
      </div>
    </footer>
  </>;
}
