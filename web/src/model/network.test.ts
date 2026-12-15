import test from 'node:test';
import assert from 'node:assert/strict';
import type { ResourceEdge, ResourceGraph, ResourceNode } from '@orrery/shared';
import { networkIndex, matchesNetwork } from './network';

const node = (id: string, type: ResourceNode['type'], props: ResourceNode['props'] = {}, parentId?: string): ResourceNode =>
  ({ id, name: id, nativeId: id, type, props, parentId, category: 'network', region: 'test', status: 'healthy' });
const edge = (source: string, target: string, kind: ResourceEdge['kind'], props?: ResourceEdge['props']): ResourceEdge =>
  ({ id: source + target, source, target, kind, props });
function graph(nodes: ResourceNode[], edges: ResourceEdge[] = []): ResourceGraph {
  return { nodes, edges, account: '000000000000', region: 'test', source: 'fixture', reports: [], collectedAt: '' };
}
const privateNet = node('private', 'subnet', { 퍼블릭: false });
const publicNet = { ...node('public', 'subnet', { 퍼블릭: true }), internetRoutes: {ipv4: true, ipv6: false} };
const lb = node('lb', 'load-balancer', { 스킴: 'internet-facing', 리스너: '1개 (HTTPS:443)' });
const tg = node('tg', 'target-group');
const svc = node('svc', 'ecs-service', { '설정 서브넷': 'private' });
const forward = edge('lb', 'tg', 'targets', { 근거: 'listener rule' });

test('placement requires evidence from every subnet and keeps network and inbound access separate', () => {
  const index = networkIndex(graph([privateNet, publicNet, node('unknown', 'subnet', { 퍼블릭: null }),
    node('group', 'autoscaling-group', { '설정 서브넷': 'private,public' }),
    node('missing', 'ecs-service', { '설정 서브넷': 'private, missing-subnet' }),
    node('eks', 'eks-cluster', { '설정 서브넷': 'private', '퍼블릭 엔드포인트': true }),
    node('db', 'rds-instance', { '퍼블릭 접근': false }, 'public'),
    node('nat', 'nat-gateway', { '퍼블릭 IP': '192.0.2.1' }, 'public'),
    node('role', 'iam-role'), node('storage', 's3-bucket', { '퍼블릭 액세스 차단': false }),
  ]));
  assert.equal(index.get('group')?.zone, 'mixed');
  for (const id of ['missing','unknown']) assert.equal(index.get(id)?.zone, 'unknown');
  assert.equal(index.get('eks')?.zone, 'internal');
  assert.equal(index.get('eks')?.access, 'direct');
  assert.equal(index.get('db')?.zone, 'external');
  assert.equal(index.get('db')?.access, 'private');
  assert.equal(index.get('nat')?.access, 'na');
  assert.equal(index.get('role')?.zone, 'na');
  assert.equal(index.get('storage')?.access, 'unknown');
});

test('EC2 addresses must match the IGW route family and SG openness alone is insufficient', () => {
  const ipv6 = { ...publicNet, id:'v6', nativeId:'v6', internetRoutes:{ipv4:false, ipv6:true} };
  const ip = { '퍼블릭 IP': '192.0.2.2' };
  const index = networkIndex(graph([publicNet, privateNet, ipv6, node('sg', 'security-group', { '인터넷 개방': true }),
    node('web','ec2-instance',ip,'public'), node('other','ec2-instance',ip,'v6'), node('no-route','ec2-instance',ip,'private'),
    node('no-ip','ec2-instance',{},'public'), node('lost','ec2-instance',ip,'absent'),
  ], [edge('no-ip','sg','attached')]));
  assert.equal(index.get('web')?.access, 'direct');
  for (const id of ['other','no-route','no-ip','lost']) assert.equal(index.get(id)?.access, 'unknown');
  assert.equal(index.get('lost')?.zone, 'unknown');
});

test('direct and indirect routes coexist and a service reference to a DB does not forward requests', () => {
  const g = graph([privateNet, node('cdn','cloudfront',{ 활성화:true }), lb, tg, svc,
    node('db','rds-instance',{ '퍼블릭 접근':false },'private')], [
    edge('cdn','lb','origin'), forward, edge('tg','svc','targets'), edge('svc','db','references'),
    edge('tg','lb','targets'),
  ]);
  const index = networkIndex(g);
  assert.equal(index.get('lb')?.access, 'both');
  assert.ok(matchesNetwork(index.get('lb')!, { access:'direct' }));
  assert.ok(matchesNetwork(index.get('lb')!, { access:'indirect' }));
  assert.equal(index.get('svc')?.zone, 'internal');
  assert.equal(index.get('svc')?.access, 'indirect');
  assert.deepEqual(index.get('svc')?.path, ['lb','tg','svc']);
  assert.equal(index.get('db')?.access, 'private');
});

test('only current forwarding configuration counts, excluding fallback TG links and zero weight', () => {
  for (const link of [edge('lb','tg','targets'), { ...forward, props:{ ...forward.props, weight:0 } },
    { ...forward, observation:{ state:'unverified' as const } }, edge('lb','tg','references')]) {
    const g = graph([lb,tg,svc], [link,edge('tg','svc','targets')]);
    assert.equal(networkIndex(g).get('svc')?.access, 'unknown');
  }
});

test('inactive, private and unverified entries do not create indirect access', () => {
  const api = { 유형:'REST', '엔드포인트 유형':'REGIONAL', 스테이지:'prod', '기본 엔드포인트 사용':true };
  const fn = node('function','lambda');
  for (const props of [api, {...api, '기본 엔드포인트 사용':false}, {...api, 스테이지:null}, {...api, '엔드포인트 유형':'PRIVATE'}]) {
    const g = graph([node('api','api-gateway',props), fn], [edge('api','function','invokes')]);
    assert.equal(networkIndex(g).get('function')?.access, props === api ? 'indirect' : 'unknown');
  }
  const index = networkIndex(graph([node('off','cloudfront',{활성화:false}),node('inner','load-balancer',{스킴:'internal'}),
    node('graphql','appsync-api',{가시성:'PRIVATE'}),node('empty','load-balancer',{스킴:'internet-facing',리스너:'0개'})],
    [edge('off','inner','origin')]));
  assert.equal(index.get('inner')?.access, 'private');
  assert.equal(index.get('graphql')?.access, 'private');
  assert.equal(index.get('empty')?.access, 'unknown');
});

test('an IPv6 route alone never makes private IPv6 space a direct entry', () => {
  const v6 = { ...publicNet, internetRoutes:{ipv4:false, ipv6:true} };
  const v6Host = node('v6host','ec2-instance',{_ipv6:true},'public');
  const inspect = (scope: boolean | null) => networkIndex(graph([
    {...v6, props:{...v6.props,_publicIpv6:scope}}, v6Host,
  ])).get('v6host')?.access;
  assert.equal(inspect(false), 'unknown');
  assert.equal(inspect(null), 'unknown');
  assert.equal(inspect(true), 'direct');
});

test('ECS public IP assignment needs IPv4 routing and incomplete host lists stay unknown', () => {
  const host = node('host','ec2-instance',{},'private');
  const bridge = node('bridge','ecs-service',{'배치 근거':'실행 태스크의 EC2 호스트', _hostCount:2},'vpc');
  const index = networkIndex(graph([publicNet,privateNet,host,bridge,
    node('fargate','ecs-service',{'설정 서브넷':'public',_assignPublicIp:true}),
    node('other','ecs-service',{'설정 서브넷':'private',_assignPublicIp:true}),
  ], [edge('bridge','host','attached',{role:'execution-host'})]));
  assert.equal(index.get('bridge')?.zone,'unknown');
  assert.equal(index.get('fargate')?.access,'direct');
  assert.equal(index.get('other')?.access,'unknown');
});

test('a scoped active IGW route takes precedence over the old default-route-only cache flag', () => {
  const igw = node('igw','internet-gateway');
  const route = {...edge('private','igw','routes',{상태:'active'}),label:'192.0.2.0/24'};
  const host = node('host','ec2-instance',{'퍼블릭 IP':'192.0.2.8'},'private');
  const index = networkIndex(graph([privateNet,igw,host],[route]));
  assert.equal(index.get('host')?.zone,'external');
  assert.equal(index.get('host')?.access,'direct');
  assert.equal(networkIndex(graph([privateNet,igw,host],[{...route,props:{상태:'blackhole'}}])).get('host')?.zone,'internal');
});
