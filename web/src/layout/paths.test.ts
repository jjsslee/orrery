import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ResourceNode, ResourceEdge } from '@orrery/shared';
import { TYPE_META } from '../model/types';
import type { SceneInput } from './scene';
import { pathIndex, pathTree, placement, startFor } from './paths';
import { offscreenBranches, pathViewport } from './pathViewport';

const node = (id: string, type: ResourceNode['type'], parentId?:string): ResourceNode =>
  ({ id, type, category:TYPE_META[type].category, parentId, name:id, nativeId:id, region:'ap-northeast-2', status:'healthy', props:{} });
const edge = (source:string, target:string, kind:ResourceEdge['kind'], props?:ResourceEdge['props']): ResourceEdge =>
  ({id:[source,target,kind,props?.pathPattern].join('|'), source,target,kind,props});
function paths(nodes:ResourceNode[], edges:ResourceEdge[], input:Partial<SceneInput> = {}) {
  return pathIndex({
    graph:{ nodes,edges,account:'000000000000',source:'test',region:'ap-northeast-2',reports:[],collectedAt:'' },
    overlays:{security:true,iam:true,encryption:true,targetGroups:false,isolated:true,traffic:true},
    categories:{compute:true,network:true,database:true,storage:true,integration:true,security:true},
    hiddenTypes:new Set(), expanded:new Set(), query:'', ...input
  });
}

test('paths keep separate CloudFront behaviors, fold target groups, and omit security attachments',()=>{
  const index = paths([node('cf','cloudfront'),node('lb','load-balancer'),node('tg','target-group'),node('svc','ecs-service'),
    node('db','rds-instance'),node('waf','waf-acl')],[
    edge('cf','lb','origin',{pathPattern:'/*',priority:2}),edge('cf','lb','origin',{pathPattern:'/api/*',priority:1}),
    edge('lb','tg','targets'),edge('tg','svc','targets'),edge('cf','waf','attached'),edge('svc','waf','references'),
    edge('svc','db','references'),edge('svc','db','references')
  ]);
  assert.equal(index.choices[0].id,'cf');
  assert.equal(startFor(index,'db'),'cf');
  const all = pathTree(index,'cf');
  assert.deepEqual(all.points[0].children.map(p=>p.edge?.props?.pathPattern),['/api/*','/*']);
  assert.deepEqual([all.rows, all.columns, all.limited], [2,4,false]);
  assert.deepEqual(all.points.filter(p=>p.node.id==='db').map(p=>p.row),[0,1]);
  const one = pathTree(index,'cf',index.next.get('cf')![1].id);
  assert.deepEqual(one.points.map(p=>p.node.id),['cf','lb','svc','db']);
  assert.equal(one.points.at(-1)?.edge?.kind,'references');
});
test('search, hidden types and placement use the same graph as the full map',()=>{
  const nodes = [node('vpc','vpc'),node('sub','subnet','vpc'),node('compute','ecs-service','sub'),node('front','cloudfront'),node('db','rds-instance')];
  const edges = [edge('front','compute','origin'),edge('compute','db','references')];
  const index = paths(nodes,edges,{query:'compute',hiddenTypes:new Set(['rds-instance'])});
  assert.equal(index.choices[0].id,'compute');
  assert.equal(pathTree(index,'front').points.length,2);
  assert.deepEqual(placement(nodes[2],index.byId),{kind:'vpc',label:'vpc',id:'vpc'});
  assert.equal(placement(nodes[3],index.byId).kind,'global');
  assert.equal(placement(nodes[4],index.byId).kind,'unknown');
  assert.equal(paths(nodes,edges,{query:'no-match'}).choices.length,0);
});
test('cycles terminate and large diagrams flag omitted branches and depth',()=>{
  const nodes = Array.from({length:70},(_,i)=>node(String(i),'lambda'));
  const cycle = paths(nodes,[edge('0','1','invokes'),edge('1','0','invokes')]);
  assert.equal(pathTree(cycle,'0').points.length,2);
  assert.ok(pathTree(cycle,'0').limited);
  const deep = paths(nodes,nodes.slice(1).map((n,i)=>edge(String(i),n.id,'invokes')));
  const wide = paths(nodes,nodes.slice(1).map(n=>edge('0',n.id,'invokes')));
  assert.equal(pathTree(deep,'0').columns,6);
  assert.ok(pathTree(deep,'0').limited);
  assert.equal(pathTree(wide,'0').points.length,60);
  assert.ok(pathTree(wide,'0').limited);
});

test('initial framing includes the gateway and nearby branches at desktop widths in both projections', () => {
  const functions = Array.from({length:14}, (_,i)=>node('fn'+i,'lambda'));
  const tree = pathTree(paths([node('api','api-gateway'), ...functions], functions.map(n=>edge('api',n.id,'invokes'))), 'api');
  for (const space of [false,true]) {
    const rowHeight = space ? 234 : 172;
    const [start,...branches] = tree.points.map(p=>({x:130+p.depth*284,y:(space ? 90 : 92)+p.row*rowHeight}));
    const bounds = { width:544, height:tree.rows*rowHeight+(space ? 8 : 38), start, branches, space };
    for (const [w,h] of [[760,210],[760,440],[1024-232,470],[1280-272,540],[1440-272,660]]) {
      const vp = pathViewport(bounds,w,h);
      const inside = (p:typeof start) => {
        const x = vp.x + p.x*vp.zoom, y = vp.y + p.y*vp.zoom;
        return x >= 94*vp.zoom && x <= w - 94*vp.zoom && y >= (space ? 86 : 46)*vp.zoom && y <= h - (space ? 91 : 46)*vp.zoom;
      };
      assert.ok(inside(start), 'gateway visible at '+w);
      assert.ok(branches.some(inside), 'immediate destination visible at '+w);
      if (h >= 440) assert.ok(vp.zoom >= .85);
      const buttons = branches.filter(p => {
        const x = vp.x + p.x*vp.zoom, y = vp.y + p.y*vp.zoom;
        return x >= 94*vp.zoom && x <= w-94*vp.zoom && y+(space?23:-46)*vp.zoom >= 0 && y+(space?91:46)*vp.zoom <= h;
      });
      assert.equal(offscreenBranches(bounds,[vp.x,vp.y,vp.zoom],w,h), 14-buttons.length);
      const all = pathViewport(bounds,w,h,undefined,true);
      assert.equal(offscreenBranches(bounds,[all.x,all.y,all.zoom],w,h), 0);
      assert.equal(offscreenBranches(bounds,[all.x+w,all.y,all.zoom],w,h), 14);
      const last = branches.at(-1)!;
      const focus = pathViewport(bounds,w,h,last);
      assert.ok(focus.y + (last.y+(space ? 91 : 46))*focus.zoom <= h);
    }
  }
});

test('fit all includes the last branch of a capped tree on a short window', () => {
  const branches = Array.from({length:59},(_,i)=>({x:414,y:90+i*234}));
  const bounds = { width:544, height:59*234+8, start:{x:130,y:branches[29].y}, branches, space:true };
  const all = pathViewport(bounds,760,210,undefined,true);
  assert.equal(offscreenBranches(bounds,[all.x,all.y,all.zoom],760,210), 0);
});

test('importing the path workspace does not construct an ELK worker', async () => {
  // The Vite worker constructor is unavailable under node. Only full-map layout should invoke it.
  const { layoutScene } = await import('./elk');
  assert.equal(typeof layoutScene, 'function');
});

test('off-screen count uses the visible button, excluding optional badges and background plates', () => {
  const start = { x:100, y:100 };
  const bounds = { width:500, height:500, start, branches:[{x:400,y:160}], space:false };
  // The 92px flat button ends at y=206. The isometric label runs from y=183 through y=251.
  assert.equal(offscreenBranches(bounds,[0,0,1],500,206),0);
  assert.equal(offscreenBranches(bounds,[0,0,1],500,205),1);
  assert.equal(offscreenBranches({...bounds,space:true},[0,-100,1],500,151),0);
  assert.equal(offscreenBranches({...bounds,space:true},[0,-100,1],500,150),1);
});

test('network filters intersect on the same resource and retain evidence behind hidden entry points', () => {
  const nodes = [node('vpc','vpc'),{...node('priv','subnet','vpc'),props:{퍼블릭:false}},
    {...node('lb','load-balancer','vpc'),props:{스킴:'internet-facing',리스너:'1개 (HTTPS:443)'}},node('tg','target-group'),
    {...node('svc','ecs-service','vpc'),props:{'설정 서브넷':'priv'}}, node('other','ec2-instance','priv')];
  const edges = [edge('lb','tg','targets',{근거:'listener rule'}),edge('tg','svc','targets')];
  const result = paths(nodes,edges,{hiddenTypes:new Set(['load-balancer']),networkFilter:{zone:'internal',access:'indirect'}});
  assert.deepEqual(result.choices.map(n=>n.id),['svc']);
  assert.equal(paths(nodes,edges,{networkFilter:{zone:'internal',access:'direct'}}).choices.length,0);
});
