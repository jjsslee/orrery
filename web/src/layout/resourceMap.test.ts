import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ResourceNode, ResourceEdge } from '@orrery/shared';
import { GroupModel } from '../canvas/GroupModel';
import { serviceAssignments } from '../model/services';
import { TYPE_META } from '../model/types';
import { groupIndex, connections, mapPositions, matchesSource } from './resourceMap';

function node(id:string, type:ResourceNode['type']='lambda', tags?:ResourceNode['tags'], parentId?:string): ResourceNode {
  return {id,type,tags,parentId,name:id,nativeId:id,category:TYPE_META[type].category,region:'us-east-1',status:'healthy',props:{}};
}
const edge=(source:string,target:string):ResourceEdge=>({source,target,id:source+target,kind:'invokes'});
function setup(nodes:ResourceNode[],edges:ResourceEdge[]=[],auto=true) {
  const assignments=serviceAssignments({nodes,edges,account:'000000000000',source:'test',region:'us-east-1',reports:[],collectedAt:''});
  return { assignments,...groupIndex(nodes,assignments,auto) };
}

test('3D supports one configuration-target type containing both network and security resources',()=>{
  const nodes=[node('a','configuration-target'),node('b','configuration-target')];
  nodes[1].category='security';
  const [group]=setup(nodes).divide(nodes,'type');
  assert.equal(group.counts.security,1);
  assert.equal(group.counts.network,1);
  const svg=renderToStaticMarkup(createElement(GroupModel,{group,center:false}));
  assert.match(svg,/<svg/);
  assert.doesNotMatch(svg,/NaN|undefined/);
});

test('service overview covers every resource once, including special tag names and untagged nodes',()=>{
  const nodes=['other','held',...Array.from({length:18},(_,i)=>String(i))].map(id=>node(id,'lambda',{Service:id}));
  nodes.push(node('missing'));
  const {cards,extra,groups}=setup(nodes).overview(nodes,'service');
  assert.equal(groups.length,21);
  assert.equal(cards.length,10);
  assert.equal(extra.length,12);
  assert.equal(cards.at(-1)?.id,'held');
  assert.ok(groups.some(g=>g.id==='service:held'));
  assert.ok(groups.some(g=>g.id==='service:other'));
  assert.deepEqual(cards.flatMap(g=>g.nodes.map(n=>n.id)).sort(),nodes.map(n=>n.id).sort());
});

test('VPC and environment groups use containment and real tags without inferring from names',()=>{
  const nodes=[node('v','vpc'),node('s','subnet',undefined,'v'),node('prod','ec2-instance',{Env:'stagING',Phase:'stg'},'s'),
    node('dev','iam-role',{environment:'dev',stage:'prod'}),node('external'),node('orphan','ec2-instance')];
  const index=setup(nodes);
  assert.deepEqual(index.divide(nodes,'vpc').map(g=>[g.id,g.nodes.length]),[['vpc:v',3],['global',1],['regional',1],['unknown',1]]);
  assert.deepEqual(nodes.map(n=>index.key(n,'environment').id),['env:','env:','env:stg','mixed','env:','env:']);
});

test('auto classification switch changes membership only, and links count internal and parallel edges separately',()=>{
  const nodes=[node('one','lambda',{Service:'A'}),node('two','lambda',{Service:'B'}),node('three'),node('four')];
  nodes[2].status='critical';
  const edges=[edge('one','three'),edge('one','two'),edge('two','one'),edge('two','missing')];
  const enabled=setup(nodes,edges);
  const groups=enabled.divide(nodes,'service');
  assert.deepEqual(groups.map(g=>[g.id,g.tagged,g.estimated,g.alerts]),[['service:A',1,1,1],['service:B',1,0,0],['held',0,0,0]]);
  assert.deepEqual(connections(groups,edges),{total:3,links:[{a:0,b:1,count:2}]});
  assert.deepEqual(connections(groups,edges,'three'),{total:1,links:[]});
  const off=setup(nodes,edges,false);
  assert.equal(off.divide(nodes,'service').at(-1)?.nodes.length,2);
  const inferred=enabled.assignments.get('three')!;
  assert.ok(matchesSource(nodes[2],inferred,'estimated',true));
  assert.ok(!matchesSource(nodes[2],inferred,'estimated',false));
  assert.ok(matchesSource(nodes[2],inferred,'held',false));
  assert.ok(matchesSource(nodes[2],inferred,'alerts',false));
  assert.ok(!nodes[2].tags);
});

test('both projections share bounded non-overlapping slots on narrow, wide and radial layouts',()=>{
  for (const compact of [true,false]) for (const radial of [true,false]) for (let n=0;n<=61;n++) {
    const {width,height,points}=mapPositions(n,radial,compact);
    assert.equal(points.length,n);
    for (const [i,p] of points.entries()) {
      assert.ok(p.x>=135 && p.x<=width-135 && p.y>=111 && p.y<=height-111);
      for (const q of points.slice(i+1)) assert.ok(Math.abs(q.x-p.x)>=270 || Math.abs(q.y-p.y)>=222);
    }
  }
  const layout=mapPositions(10,false,false,[{a:0,b:9,count:43}]);
  assert.ok(Math.abs(layout.points[0].x-layout.points[9].x)<=298);
  assert.ok(Math.abs(layout.points[0].y-layout.points[9].y)<=226);
});
