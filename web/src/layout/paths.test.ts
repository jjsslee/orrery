import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ResourceNode, ResourceEdge } from '@orrery/shared';
import { TYPE_META } from '../model/types';
import type { SceneInput } from './scene';
import { pathIndex, pathTree, placement, startFor } from './paths';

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

test('network filters intersect on the same resource and retain evidence behind hidden entry points', () => {
  const nodes = [node('vpc','vpc'),{...node('priv','subnet','vpc'),props:{퍼블릭:false}},
    {...node('lb','load-balancer','vpc'),props:{스킴:'internet-facing',리스너:'1개 (HTTPS:443)'}},node('tg','target-group'),
    {...node('svc','ecs-service','vpc'),props:{'설정 서브넷':'priv'}}, node('other','ec2-instance','priv')];
  const edges = [edge('lb','tg','targets',{근거:'listener rule'}),edge('tg','svc','targets')];
  const result = paths(nodes,edges,{hiddenTypes:new Set(['load-balancer']),networkFilter:{zone:'internal',access:'indirect'}});
  assert.deepEqual(result.choices.map(n=>n.id),['svc']);
  assert.equal(paths(nodes,edges,{networkFilter:{zone:'internal',access:'direct'}}).choices.length,0);
});
