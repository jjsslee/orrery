import { useId } from 'react';
import type { ResourceNode } from '@orrery/shared';
import { TYPE_META } from '../model/types';

/** A fixed isometric projection, with screen-aligned labels rendered outside the model. */
export function IsoResource({ node }: { node:ResourceNode }) {
  const id = useId();
  const Icon = TYPE_META[node.type].icon;
  const paint = (part:string) => `url(#${id}-${part})`;
  const block = (y:number, height:number, width:number) => {
    const top = y-height, side = width/2;
    return <g strokeLinejoin="round">
      <path d={`M${-width} ${top}l${width} ${side}v${height}l${-width} ${-side}z`} fill={paint('left')}/>
      <path d={`M${width} ${top}l${-width} ${side}v${height}l${width} ${-side}z`} fill={paint('right')}/>
      <path d={`M${-width} ${top}l${width} ${-side} ${width} ${side} -${width} ${side}z`} fill={paint('lid')}/>
    </g>;
  };
  const shape = () => {
    if (node.type==='cloudfront') return <g transform="translate(0,-32)">
      <circle r="27" fill={paint('left')}/>
      <g fill="none" stroke="#efeaff"><ellipse rx="12" ry="27"/><ellipse rx="27" ry="8"/>
        <path d="M-24 -13Q0 -4 24 -13M-24 13Q0 22 24 13M0 -27V27"/>
        <ellipse rx="39" ry="11" transform="rotate(-30)" strokeWidth="2"/><circle cx="30" cy="-22" r="3" fill="white"/>
      </g></g>;
    if (node.type==='ecs-service' || node.type==='ec2-instance') return [-9,-24,-39].map(y=>
      <g key={y}>{block(y,10,26)}<path d={`M-21 ${y-6}l12 6`} stroke="white" strokeWidth="2"/><circle cx="20" cy={y-3} r="1.6" fill="white"/></g>);
    if (node.category==='database') return [-9,-24,-39].map(y=>
      <g transform={`translate(0,${y})`} key={y}>
        <path d="M-24 0a24 10 0 0 0 48 0v-12h-48z" fill={paint('left')}/>
        <ellipse cy="-12" rx="24" ry="10" fill={paint('lid')}/><circle cx="-12" cy="2" r="1.2" fill="white"/>
      </g>);
    if (node.type==='s3-bucket') return <>
      <path d="M-27 -47L-19 -10Q0 5 19 -10L27 -47Z" fill={paint('left')}/>
      <ellipse cy="-47" rx="27" ry="10" fill={paint('lid')}/><ellipse cy="-47" rx="21" ry="6" fill={paint('right')}/>
      <path d="M-24 -37Q0 -4 24 -37" fill="none" stroke="white" strokeWidth="2"/>
    </>;
    return <>{block(-9,9,31)}<g transform="matrix(1 .26 0 1 0 -39)">
      <rect x="-20" y="-23" width="43" height="46" rx="7" fill={paint('right')}/>
      <rect x="-24" y="-21" width="43" height="46" rx="7" fill={paint('left')}/>
      <Icon x="-17" y="-13" size={30} color="white" strokeWidth={1.8}/>
    </g></>;
  };
  return <svg viewBox="-65 -74 130 110" className="iso-resource" stroke="currentColor" strokeWidth=".9" aria-hidden>
    <defs>
      {([['lid',95,52],['right',42,16],['left',77,29]] as const).map(([part,a,b])=>
        <linearGradient key={part} id={id+'-'+part} x2="1" y2=".5">
          <stop stopColor={`color-mix(in srgb, currentColor ${a}%, #162353)`}/>
          <stop offset="1" stopColor={`color-mix(in srgb, currentColor ${b}%, #0a1231)`}/>
        </linearGradient>)}
    </defs>
    <ellipse cy="11" rx="50" ry="20" fill="#03081b" fillOpacity=".3" stroke="none"/>
    {block(8,8,48)}{shape()}
  </svg>;
}
