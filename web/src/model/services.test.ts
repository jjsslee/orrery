import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ResourceNode, ResourceEdge, ResourceGraph } from '@orrery/shared';
import { TYPE_META } from './types';
import { serviceAssignments } from './services';

function node(id:string,type:ResourceNode['type'],service?:string):ResourceNode {
  return {id,nativeId:id,type,name:id,category:TYPE_META[type].category,status:'healthy',region:'us-east-1',
    props:{},tags:service ? {Service:service} : undefined};
}
function edge(source:string,target:string,kind:ResourceEdge['kind']):ResourceEdge {
  return {id:[source,target,kind].join('-'),source,target,kind};
}
const graph=(nodes:ResourceNode[],edges:ResourceEdge[]):ResourceGraph=>({
  nodes,edges,source:'test',region:'us-east-1',reports:[],account:'000000000000',collectedAt:'',
});

test('explicit Service values win and only the first two supported hops are considered',()=>{
  const g=graph([node('cf','cloudfront','  app '),node('lb','load-balancer'),node('tg','target-group',' '),
    node('svc','ecs-service'),node('other','lambda','other')],[
    edge('cf','lb','origin'),edge('lb','tg','targets'),edge('tg','svc','targets'),edge('cf','other','invokes'),
  ]);
  const before=structuredClone(g);
  const assignments=serviceAssignments(g);
  assert.deepEqual([...assignments.values()].map(a=>[a.reason,a.service]),[
    ['tag','app'],['direct','app'],['via','app'],['weak',undefined],['tag','other'],
  ]);
  assert.deepEqual(assignments.get('tg')!.paths.get('app')!.map(s=>s.node.id),['lb','cf']);
  assert.deepEqual(g,before);
});

test('multiple services remain unassigned even when only one is directly linked',()=>{
  const g=graph([node('a','lambda','A'),node('relay','lambda'),node('b','api-gateway','B'),node('db','dynamodb-table')],[
    edge('a','db','references'),edge('relay','db','references'),
    edge('b','relay','invokes'),edge('db','db','references'),
  ]);
  for (const edges of [g.edges,[...g.edges].reverse()]) {
    const a=serviceAssignments({...g,edges}).get('db')!;
    assert.equal(a.reason,'many');
    assert.equal(a.service,undefined);
    assert.equal(a.paths.size,2);
    assert.equal(a.paths.get('A')!.length,1);
    assert.equal(a.paths.get('B')!.length,2);
  }
  g.nodes[2].tags={Service:'A'};
  const same=serviceAssignments(g).get('db')!;
  assert.equal(same.reason,'direct');
  assert.equal(same.paths.size,1);
});

test('IAM and security groups can inherit service names but cannot assign them to their clients',()=>{
  const g=graph([node('app','lambda','A'),node('sg','security-group'),node('role','iam-role'),node('net','subnet'),
    node('other','ec2-instance'),node('tagged','iam-role','B'),node('unseen','lambda'),node('key','kms-key')],[
    edge('app','sg','attached'),edge('app','role','assumes'),edge('app','net','attached'),
    edge('other','role','assumes'),edge('other','sg','attached'),edge('other','tagged','assumes'),
    edge('unknown','unseen','references'),edge('unseen','unseen','invokes'),edge('key','app','encrypts'),
  ]);
  const assignments=serviceAssignments(g);
  assert.deepEqual([...assignments.values()].map(a=>a.reason),['tag','direct','direct','weak','weak','tag','alone','weak']);
});

test('configuration references do not infer a client from a shared dependency',()=>{
  const g=graph([node('db','dynamodb-table','A'),node('fn','lambda'),node('cron','scheduler'),node('task','lambda','B'),
    node('policy','configuration-target')],[
    edge('fn','db','references'),edge('cron','task','references'),edge('task','policy','references'),
  ]);
  const a=serviceAssignments(g);
  assert.equal(a.get('fn')?.reason,'weak');
  assert.equal(a.get('cron')?.service,'B');
  assert.equal(a.get('policy')?.reason,'weak');
});
