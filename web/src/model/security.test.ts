import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ResourceGraph, ResourceNode, ResourceEdge } from '@orrery/shared';
import { securityRows } from './security';

const node = (type: ResourceNode['type'], id: string, props: ResourceNode['props'] = {}): ResourceNode =>
  ({ id, name:id, nativeId:id, type, region:'ap-northeast-2', category:'network', status:'healthy', props });
function graph(nodes: ResourceNode[], edges: ResourceEdge[] = []): ResourceGraph {
  return { nodes, edges, reports:[], collectedAt:'2026-12-15T00:00:00Z', account:'000000000000', region:'ap-northeast-2', source:'test',
    coverage: ['APPLICATION_LOAD_BALANCER','APPSYNC','API_GATEWAY'].map(type => ({
      collector:'waf', key:'waf:associations:'+type, state:'complete', operation:'ListResourcesForWebACL', attemptedAt:''
    })) };
}
const alb = node('load-balancer','alb',{유형:'application',스킴:'internet-facing'});
const cf = node('cloudfront','cdn',{활성화:true,WAF:false});
const acl = {...node('waf-acl','waf-acl:demo',{ '기본 동작':'BLOCK'}), arn:'demo', wafRules:[]};
const api = {...node('api-gateway','api',{유형:'REST','엔드포인트 유형':'REGIONAL'}), wafStages:[{name:'prod',webAclArn:'demo'},{name:'dev'}]};
test('REST endpoints use the stage of each WAF row even when an adjacent stage has different coverage', () => {
  const host = 'api.execute-api.ap-northeast-2.amazonaws.com';
  const rest = {...api, props:{...api.props,엔드포인트:host}};
  const rows = securityRows(graph([rest,acl]),rest.id);
  assert.deepEqual(rows.map(r=>[r.stage,r.state,r.endpoints]),[
    ['dev','gap',['https://'+host+'/dev']],['prod','observed',['https://'+host+'/prod']]
  ]);
  for (const item of [
    {...rest,props:{...rest.props,'기본 엔드포인트 사용':false}},
    {...rest,props:{...rest.props,'엔드포인트 유형':'PRIVATE'}},
    {...rest,props:{...rest.props,엔드포인트:host+'@example.org'}},
    {...rest,wafStages:undefined}, {...rest,wafStages:[]}, {...rest,wafStages:[{name:'../other'}]}
  ]) assert.ok(securityRows(graph([item])).every(row=>!row.endpoints?.length));
});
test('links use the distribution domain, GraphQL path and actual public web listeners only', () => {
  const cdn = {...cf,props:{...cf.props,도메인:'dexample.cloudfront.net'}};
  const lb = {...alb,props:{...alb.props,DNS:'demo-01.ap-northeast-2.elb.amazonaws.com',리스너:'2개 (HTTPS:8443, HTTP:80)'}};
  const gql = node('appsync-api','gql',{_apiKind:'graphql',가시성:'GLOBAL',엔드포인트:'demo.appsync-api.ap-northeast-2.amazonaws.com'});
  const urls = (n:ResourceNode)=>securityRows(graph([n]))[0].endpoints;
  assert.deepEqual(urls(cdn),['https://dexample.cloudfront.net/']);
  assert.deepEqual(urls(gql),['https://demo.appsync-api.ap-northeast-2.amazonaws.com/graphql']);
  assert.deepEqual(urls(lb),['https://demo-01.ap-northeast-2.elb.amazonaws.com:8443/','http://demo-01.ap-northeast-2.elb.amazonaws.com/']);
  for (const item of [
    {...cdn,props:{...cdn.props,활성화:false}}, {...cdn,props:{...cdn.props,도메인:'dexample.cloudfront.net.evil.invalid'}},
    {...lb,props:{...lb.props,스킴:'internal'}}, {...lb,props:{...lb.props,리스너:'1개 (TCP:443)'}},
    {...gql,props:{...gql.props,가시성:'PRIVATE'}}
  ]) assert.ok(!urls(item)?.length);
});
test('WAF gaps use direct configuration and complete regional association coverage per resource type', () => {
  const g = graph([cf, alb, node('appsync-api','gql',{_apiKind:'graphql',가시성:'GLOBAL'})]);
  assert.deepEqual(securityRows(g).map(r=>r.state), ['gap','gap','gap']);
  g.coverage![0].state='partial';
  assert.deepEqual(securityRows(g).filter(r=>r.state==='gap').map(r=>r.node.id), ['cdn','gql']);
  g.coverage=undefined;
  assert.deepEqual(securityRows(g).filter(r=>r.state==='unknown').map(r=>r.node.id), ['alb','gql']);
  g.edges=[{id:'o',source:'cdn',target:'alb',kind:'origin'}];
  g.nodes[0]={...cf,props:{활성화:true,WAF:true}};
  g.coverage=graph([]).coverage;
  assert.equal(securityRows(g).find(r=>r.node===alb)?.state,'review');
});
test('inactive, internal, unsupported and private targets do not produce WAF gaps', () => {
  const g = graph([node('cloudfront','off',{활성화:false,WAF:false}), node('load-balancer','int',{유형:'application',스킴:'internal'}),
    node('appsync-api','private',{_apiKind:'graphql',가시성:'PRIVATE'}),node('appsync-api','event',{_apiKind:'event'}),
    node('load-balancer','nlb',{유형:'network',스킴:'internet-facing'}),node('api-gateway','v2',{유형:'HTTP'}),
    {...api, props:{...api.props,'엔드포인트 유형':'PRIVATE'}}]);
  assert.equal(securityRows(g).filter(r=>r.state==='gap').length,0);
  assert.equal(securityRows(g).length,5);
});
test('a single attached API stage does not hide an uncovered sibling or imply missing stages on failed reads', () => {
  const g = graph([api,acl],[{id:'attach',kind:'attached',source:'api',target:acl.id}]);
  assert.deepEqual(securityRows(g).filter(r=>r.group==='WAF 연결').map(r=>[r.stage,r.state,r.policies?.length]), [['dev','gap',0],['prod','observed',1]]);
  g.coverage![2].state='partial';
  assert.equal(securityRows(g).find(r=>r.stage==='dev')?.state,'unknown');
  g.nodes[0]={...api,wafStages:undefined};
  assert.equal(securityRows(g).find(r=>r.group==='WAF 연결')?.state,'unknown');
});
test('missing values never count as disabled. Broad ingress is for review, not evidence of a missing control', () => {
  const g = graph([node('s3-bucket','a',{'퍼블릭 액세스 차단':null}),node('s3-bucket','b',{'퍼블릭 액세스 차단':false}),
    node('ebs-volume','c',{암호화:null}),node('efs','d',{암호화:false}),node('rds-instance','e',{암호화:true,'퍼블릭 접근':true}),
    node('security-group','f',{'인터넷 개방':true}),node('acm-certificate','g',{만료:'2026-12-25T00:00:00Z'})]);
  const ids = (state:string) => securityRows(g).filter(r=>r.state===state).map(r=>r.node.id);
  assert.deepEqual(ids('gap'), ['b','d']);
  assert.deepEqual(ids('unknown'), ['a','c']);
  assert.deepEqual(ids('review'), ['e','f','g']);
});

test('EC2 gaps identify unencrypted attached volumes, while missing live or cached fields remain unconfirmed',()=>{
  const g = graph([node('ec2-instance','ec2',{볼륨:'demo','연결 EBS 암호화':false,'미암호화 EBS':'vol-1'}),
    node('ec2-instance','old',{볼륨:'demo'}),node('cloudfront','cf',{활성화:true}),alb]);
  g.collectionBudget={calls:1,maxCalls:1,timeoutMs:1,exhausted:true};
  const rows = securityRows(g);
  assert.deepEqual(rows.filter(r=>r.state==='gap').map(r=>[r.node.id,r.reason]),[['ec2','vol-1']]);
  assert.deepEqual(rows.filter(r=>r.state==='unknown').map(r=>r.node.id),['alb','cf','old']);
});
test('CloudFront origin paths scoped to one REST stage do not suppress a gap on another stage',()=>{
  const cdn = {...cf,props:{활성화:true,WAF:true}};
  const rest = {...api,wafStages:[{name:'prod'},{name:'dev'}]};
  const g = graph([cdn,rest],[{id:'o',source:cdn.id,target:rest.id,kind:'origin',props:{originPath:'/prod/orders'}}]);
  const results = () => Object.fromEntries(securityRows(g,rest.id).map(r=>[r.stage,r.state]));
  assert.deepEqual(results(),{prod:'review',dev:'gap'});
  g.edges.push({id:'o2',source:cdn.id,target:rest.id,kind:'origin',props:{originPath:'/dev'}});
  assert.deepEqual(results(),{prod:'review',dev:'review'});
  g.edges=[{id:'o',source:cdn.id,target:rest.id,kind:'origin',props:{originPath:''}}];
  assert.deepEqual(results(),{prod:'review',dev:'review'});
});
