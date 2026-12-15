import { memo, type ReactNode } from 'react';
import type { Category, ResourceType } from '@orrery/shared';
import type { Group } from '../layout/resourceMap';
import { CATEGORY_ORDER } from '../model/types';

const steel = ['#c5d1d9','#8497a7','#516374'];
const slab = ['#283745','#344758','#1c2936'];
const outline = ['#41505b','#293945','#1d2a34'];
export const paint: Record<Category,string> = {
  network:'#90abdc',compute:'#dfa865',database:'#65b8c6',storage:'#83bf9c',integration:'#bc9bd1',security:'#dc8c84',
};

// Keep the same 2:1 projection on every face, including markings and ports.
function box(w:number,d:number,h:number,z=0, left?:ReactNode, right?:ReactNode, top?:ReactNode, colors=steel) {
  const x=(w+d)/2,y=(w-d)/4;
  return <g transform={`translate(0 ${ -z })`} stroke={colors===steel?'#192633':'#758b9a'} strokeWidth={.7} strokeLinejoin="round">
    <path d={`M${-x} ${-y}l${w} ${w/2}v${-h}l${-w} ${-w/2}z`} fill={colors[1]}/>
    <path d={`M${2*y} ${x/2}l${d} ${-d/2}v${-h}l${-d} ${d/2}z`} fill={colors[2]}/>
    <path d={`M${-x} ${-y-h}l${w} ${w/2} ${d} ${-d/2} ${-w} ${-w/2}z`} fill={colors[0]}/>
    {left && <g stroke="none" transform={`matrix(1 .5 0 1 ${-x} ${-y-h})`}>{left}</g>}
    {right && <g stroke="none" transform={`matrix(1 -.5 0 1 ${2*y} ${x/2-h})`}>{right}</g>}
    {top && <g stroke="none" transform={`matrix(1 .5 1 -.5 ${-x} ${-y-h})`}>{top}</g>}
  </g>;
}
const deck = box(104,104,5,0,null,null,<path stroke="#374957" d="M12 4v96M32 4v96M52 4v96M72 4v96M92 4v96M4 12h96M4 32h96M4 52h96M4 72h96M4 92h96"/>,slab);
const marks: Partial<Record<ResourceType,string>> = {
  lambda:'M5 23h5l9-18h5M12 14l6 10',
  'api-gateway':'M12 6h-3v5l-4 2 4 2v5h3M22 6h3v5l4 2-4 2v5h-3',
  subnet:'M8 6h18v14H8zM17 6v14M8 13h18', 'vpc-endpoint':'M7 9h6v8H7zM21 9h6v8h-6zM13 13h8',
  'load-balancer':'M13 20h8v-4h-8zM17 16V11M6 6V11H28V6M17 11V6',
  'target-group':'M26 13a9 8 0 1 0-18 0 9 8 0 0 0 18 0M21 13a4 3 0 1 0-8 0 4 3 0 0 0 8 0',
  'appsync-api':'M17 6L8 20H26ZM8 6H26L17 20Z',cloudfront:'M6 12h22m-5 -4 5 4-5 4M28 22H6l5 -4m-5 4 5 4',
  'iam-role':'M9 16a5 5 0 1 0 10 0 5 5 0 0 0-10 0M6 5v2q8 6 16 0v-2',
  secret:'M10 14a4 4 0 1 1 0 .1L22 4M19 7l2 2','security-group':'M6 19l8 3 8-3v-8l-8-6-8 6Z',
  'waf-acl':'M5 20h18V6H5zM5 15h18M5 10h18M11 20v-5M17 15v-5M11 10V6',
};
function unit(c: Category, n:number, type?:ResourceType) {
  const h=Math.min(67,20+Math.round(Math.log2(n+1)*6.4));
  const color=paint[c];
  const mark=type && marks[type] && <path d={marks[type]} fill="none" stroke="#394f64" strokeWidth={2}/>;
  switch (c) {
    case 'network': return Array.from({length:Math.min(5,1+Math.ceil(n/7))},(_,i)=><g key={i}>
      {box(34,25,10,11*i,
        <><rect width={34} height={2} fill={color}/><path stroke="#182736" strokeWidth={3} strokeDasharray="3 2" d="M3 6h29"/></>,
        <path stroke="#273645" strokeWidth={1.4} d="M4 3h17M4 7h17"/>,
        mark||<path stroke="#758899" strokeWidth={1.8} strokeDasharray="2 2" d="M5 8h26M5 12h26M5 16h26"/>)}
    </g>);
    case 'compute': return box(27,28,h,0,
      <><rect width={27} height={3} fill={color}/>{Array.from({length:Math.floor((h-6)/7)},(_,i)=><g key={i} transform={`translate(3 ${4+7*i})`}>
        <rect width={21} height={5} fill="#283947"/><path d="M2 2h13" stroke="#91a3ac"/><rect x={17} y={1} width={2} height={2} fill={color}/>
      </g>)}</>,null,mark||<path d="M4 8h19M4 18h19" stroke="#9aabb7" strokeWidth={7}/>);
    case 'database': return Array.from({length:Math.min(5,2+Math.floor(Math.log2(n+1)/1.6))},(_,i)=><g key={i} transform={`translate(0 ${-12*i})`}>
      <path d="M-19 -11v11a19 9.5 0 0 0 38 0v-11" fill="#647c91" stroke="#182836"/>
      <path d="M-19 -11v11q.4 8 15 9.3v-11" fill="#8ea2b3"/><path d="M8 -11v19.5Q18 7 19 0v-11" fill="#44596e"/>
      <ellipse cy="-11" rx="19" ry="9.5" fill="#bfccd6" stroke="#293b4a"/>
      <path d="M-19 -9a19 9.5 0 0 0 38 0" fill="none" stroke={color} strokeWidth="1.8"/>
      <path d="M-12 2l4 1" stroke="#dce6ee" strokeWidth="1.5"/>
    </g>);
    case 'storage': return Array.from({length:Math.min(3,1+Math.floor(Math.log2(n+1)/2))},(_,i)=><g key={i}>
      {box(31,30,13,14*i,<><rect x={2} y={2} width={27} height={9} fill="#54697a"/><path stroke="#c8d4dc" strokeWidth={2} d="M10 5h11"/></>,
        <rect x={3} y={2} width={24} height={9} fill="#435664"/>,<rect y={2} width={31} height={5} fill={color}/>)}
    </g>);
    case 'integration': return [-1,0,1].map(i=><g key={i} transform={`translate(${i*12} ${i*6})`}>
      {box(9,25,Math.max(13,h-(i+1)*9),0,<rect width={9} height={4} fill={color}/>,null,<rect y={2} width={9} height={6} fill={color}/>)}
    </g>);
    case 'security': return box(28,27,h,0,
      <><rect width={28} height={3} fill={color}/><rect x={3} y={5} width={21} height={h-9} stroke="#516372" strokeWidth={2} fill="#92a5b3"/>
        <path d={`M20 ${h/2-3}v7M6 9h10`} stroke="#233241" strokeWidth={2}/></>,
      <path stroke="#283948" strokeWidth={1.5} d="M4 7h19M4 11h19M4 15h19"/>,mark||<rect width={27} height={24} fill={color}/>);
  }
}

export const GroupModel=memo(function GroupModel({group,center}:{group:Group;center:boolean}) {
  const items=CATEGORY_ORDER.filter(c=>group.counts[c]).sort((a,b)=>group.counts[b]-group.counts[a]);
  const slots=items.length===1 ? [[0,0,group.type ? 1.5 : 1.1]] : items.length===2 ? [[-19,-10,1],[24,7,.85]]
    : items.length<5 ? [[0,-20,1],[-39,0,.92],[39,0,.92],[-4,18,.77]]
    : [[0,-23,.95],[-48,1,.8],[48,1,.8],[-23,17,.67],[23,17,.65],[0,31,.5]];
  const scale = center ? 1.08 : group.type ? .87 : Math.min(1.07,.76+.045*Math.log2(group.nodes.length+1));
  return <svg aria-hidden viewBox="-135 -115 270 226" className="group-model">
    <g transform={`translate(0 3) scale(${scale})`}>
      <path d="M-109 8L0 -46L109 8L0 63Z" fill="#0a1017"/>{deck}
      {items.map((c,i)=>{
        const [x,y,size]=slots[i];
        return <g key={c} transform={`translate(${x} ${y-5}) scale(${size})`}>
          <path d="M-28 0L0 -14L38 -3L6 15Z" fill="#15222d"/>
          {group.id==='held'?box(26,26,Math.max(14,48-i*9),0,null,null,null,outline):unit(c,group.counts[c],group.type)}
        </g>;
      })}
    </g>
  </svg>;
});
