import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedulerCollector } from './scheduler.ts';
import { transitCollector } from './transit.ts';
import { certificatesCollector, certificateStatus } from './certificates.ts';
import { wafCollector } from './waf.ts';
import { edgeCollector } from './edge.ts';
import { ec2Collector } from './ec2.ts';
import { runCollectors } from './index.ts';
import { mergeStatus, preserveEc2Checks, STATUS_COLLECTORS, statusFromCollection } from '../graph/status.ts';
import { s3Collector } from './s3.ts';
import { discoveryCollector } from './discovery.ts';
import { opensearchCollector } from './opensearch.ts';
import { ClientFactory } from '../aws/clients.ts';
import { isReadOnlyCommand } from '../aws/readonly-guard.ts';
import type { CollectorContext } from './types.ts';
import { assembleGraph } from '../graph/assemble.ts';
import { attempt, collect } from './util.ts';
import type { RelationCoverage, ResourceNode } from '@orrery/shared';

const account = '000000000000';
const region = 'ap-northeast-2';
const scope = { account, region, source: 'profile:test' };
function context(reply: (name: string, input: any, region: string) => any): CollectorContext {
  const clients = new ClientFactory(region, async () => ({ accessKeyId: 'dummy', secretAccessKey: 'dummy' }));
  const get = clients.get.bind(clients);
  clients.get = ((ctor: any, override?: string) => {
    const client = get(ctor, override) as any;
    client.send = async (command: any) => {
      assert.ok(isReadOnlyCommand(command.constructor.name));
      return reply(command.constructor.name, command.input, override ?? region);
    };
    return client;
  }) as typeof clients.get;
  return { account, region, clients, limit: (fn) => fn(), log: () => {} };
}

for (const [collector, command, firstPage, id] of [
  ['ec2', 'DescribeInstancesCommand', { Reservations: [{ Instances: [{ InstanceId: 'i-demo', State: { Name: 'stopped' } }] }], NextToken: 'more' }, 'ec2-instance:i-demo'],
  ['network', 'DescribeVpcsCommand', { Vpcs: [{ VpcId: 'vpc-demo' }], NextToken: 'more' }, 'vpc:vpc-demo'],
  ['lambda', 'ListFunctionsCommand', { Functions: [{ FunctionName: 'demo' }], NextMarker: 'more' }, 'lambda:demo'],
  ['rds', 'DescribeDBInstancesCommand', { DBInstances: [{ DBInstanceIdentifier: 'demo' }], Marker: 'more' }, 'rds-instance:demo'],
] as const) {
  test(`${collector} keeps page one when page two fails and distinguishes a complete empty list`, async () => {
    const ctx = context((name, input) => {
      if (name !== command) return {};
      if (input.Marker || input.NextToken) throw Object.assign(new Error('page two'), { name: 'AccessDenied' });
      return firstPage;
    });
    const { outputs, reports } = await runCollectors(ctx, undefined, [collector]);
    assert.deepEqual(outputs[0].nodes.map(n => n.id), [id]);
    assert.equal(reports[0].ok, false);
    assert.match(reports[0].error ?? '', /AccessDenied/);
    assert.ok(outputs[0].coverage?.some(c => c.state === 'partial' && c.errorCode === 'AccessDenied' && !c.succeededAt));
    if (collector === 'ec2') {
      const cleanup = assembleGraph(outputs, reports, scope).cleanup!;
      assert.equal(cleanup.coverage.find(c => c.ruleId === 'stopped-ec2')?.state, 'error');
      assert.deepEqual(cleanup.findings, []);
    }
    const empty = await runCollectors(context(() => ({})), undefined, [collector]);
    assert.equal(empty.reports[0].ok, true);
    assert.equal(empty.outputs[0].nodes.length, 0);
  });
}

function ec2Pass(state: string, check: 'ok' | 'impaired' | 'denied' | 'missing') {
  return runCollectors(context(name => {
    if (name === 'DescribeInstancesCommand') return { Reservations: [{ Instances: [{ InstanceId: 'i-demo', State: { Name: state } }] }] };
    if (name === 'DescribeInstanceStatusCommand') {
      if (check === 'denied') throw new Error('AccessDenied');
      if (check !== 'missing') return { InstanceStatuses: [{ InstanceId: 'i-demo', InstanceStatus: { Status: check }, SystemStatus: { Status: 'ok' } }] };
    }
    return {};
  }), undefined, ['ec2']);
}

test('partial route table inventory cannot establish an implicit main table for a subnet', async () => {
  const result = await runCollectors(context((name, input) => {
    if (name === 'DescribeSubnetsCommand') return { Subnets: ['explicit', 'unknown'].map(SubnetId => ({ SubnetId, VpcId: 'vpc-demo' })) };
    if (name === 'DescribeRouteTablesCommand') {
      if (input.NextToken) throw new Error('page two');
      return { RouteTables: [
        { RouteTableId: 'rt-main', VpcId: 'vpc-demo', Associations: [{ Main: true }] },
        { RouteTableId: 'rt-explicit', VpcId: 'vpc-demo', Associations: [{ SubnetId: 'explicit' }] },
      ], NextToken: 'more' };
    }
    return {};
  }), undefined, ['network']);
  assert.deepEqual(result.outputs[0].nodes.map(n => n.props['라우트 테이블']), ['rt-explicit', null]);
});

test('an incomplete volume list keeps individual volumes and cannot confirm all disks encrypted', async () => {
  const result = await runCollectors(context((name, input) => {
    if (name === 'DescribeInstancesCommand') return { Reservations: [{ Instances: [{ InstanceId: 'i-demo' }] }] };
    if (name === 'DescribeVolumesCommand') {
      if (input.NextToken) throw new Error('page two');
      return { Volumes: [
        { VolumeId:'vol-demo', Encrypted:true, Attachments:[{ InstanceId:'i-demo', State:'attached' }] },
        { VolumeId:'vol-detached', State:'available', Attachments:[] },
      ], NextToken:'more' };
    }
    return {};
  }), undefined, ['ec2']);
  const graph = assembleGraph(result.outputs, result.reports, scope);
  assert.ok(graph.nodes.some(n => n.nativeId === 'vol-detached'));
  assert.equal(graph.nodes.find(n => n.nativeId === 'i-demo')?.props['연결 EBS 암호화'], null);
  assert.deepEqual(graph.cleanup!.findings, []);
});

test('full collection keeps the last check only across matching scopes', async () => {
  const first = await ec2Pass('running', 'impaired');
  const previous = assembleGraph(first.outputs, first.reports, scope);
  const next = await ec2Pass('running', 'denied');
  const graph = assembleGraph(next.outputs, next.reports, scope);
  preserveEc2Checks(graph, { ...previous, account:'other' });
  assert.equal(graph.nodes[0].props['마지막 상태 검사'], null);
  preserveEc2Checks(graph, previous);
  assert.equal(graph.nodes[0].status, 'unknown');
  assert.equal(graph.nodes[0].props['마지막 상태 검사'], 'ok / impaired');
  assert.equal(graph.nodes[0].props['상태 검사 확인 시각'], previous.nodes[0].props['상태 검사 확인 시각']);
});

test('live refresh skips ELB configuration but updates cached rule edges, target health and alarms', async () => {
  const calls: string[] = [];
  const lbs = Array.from({ length:20 }, (_,i) => ({ LoadBalancerArn:`lb-${i}`, LoadBalancerName:`lb-${i}`, Type:'application', State:{Code:'active'} }));
  const groups = Array.from({ length:40 }, (_,i) => ({ TargetGroupArn:`tg-${i}`, TargetGroupName:`tg-${i}`, TargetType:'ip', LoadBalancerArns:[`lb-${i%20}`] }));
  let live = false;
  const ctx = context((name, input) => {
    calls.push(name);
    if (name === 'DescribeLoadBalancersCommand') return { LoadBalancers:lbs };
    if (name === 'DescribeTargetGroupsCommand') return { TargetGroups:groups };
    if (name === 'DescribeListenersCommand') {
      const index = Number(input.LoadBalancerArn.split('-')[1]);
      return { Listeners:[index,index + 20].map(i => ({ ListenerArn:`listener-${i}`, Protocol:'HTTPS', Port:443 })) };
    }
    if (name === 'DescribeRulesCommand') return { Rules:[{ RuleArn:input.ListenerArn, Actions:[{ Type:'forward', TargetGroupArn:input.ListenerArn.replace('listener','tg') }] }] };
    if (name === 'DescribeTargetHealthCommand') return { TargetHealthDescriptions:[{ Target:{Id:'192.0.2.1',Port:8080}, TargetHealth:{State:live?'unhealthy':'healthy'} }] };
    return {};
  });
  const initial = await runCollectors(ctx, undefined, STATUS_COLLECTORS);
  assert.equal(initial.budget.calls, 121);
  const graph = assembleGraph(initial.outputs, initial.reports, scope);
  const rules = graph.edges.filter(e => e.configurationId?.startsWith('rule|'));
  assert.equal(rules.length, 40);
  assert.ok(rules.every(e => e.status === 'healthy'));
  const afterFullPass = statusFromCollection(graph);
  assert.equal(calls.length, 121);
  assert.equal(afterFullPass.nodes['target-group:tg-0'].props?.['정상/전체'], '1/1');
  assert.ok(rules.every(e => afterFullPass.edges[e.id] === 'healthy'));
  assert.equal(afterFullPass.statusObservation?.succeededAt, graph.collectedAt);
  graph.nodes.push({ id:'lambda:demo', nativeId:'demo', name:'demo', type:'lambda', region, category:'compute', status:'healthy', props:{} });
  live = true;
  calls.length = 0;
  const liveContext = { ...ctx, statusGraph: graph };
  const tick = await runCollectors(liveContext, undefined, STATUS_COLLECTORS);
  assert.equal(tick.budget.calls, 58);
  assert.equal(calls.filter(c => c === 'DescribeTargetHealthCommand').length, 40);
  assert.ok(!calls.some(c => ['DescribeListenersCommand','DescribeRulesCommand','DescribeTagsCommand'].includes(c)));
  tick.outputs.push({ nodes:[], edges:[], alarms:[{name:'demo',region,namespace:'AWS/Lambda',state:'ALARM',dimensions:{FunctionName:'demo'}}] });
  tick.reports.push({collector:'alarms',ok:true,durationMs:0,nodes:0,edges:0});
  const bundle = mergeStatus(graph, tick.outputs, tick.reports);
  assert.ok(rules.every(e => bundle.edges[e.id] === 'critical' && e.status === 'critical'));
  assert.equal(bundle.nodes['target-group:tg-0'].status, 'critical');
  assert.equal(bundle.nodes['ip-target:tg-0/192.0.2.1:8080'].status, 'critical');
  assert.equal(bundle.nodes['lambda:demo'].status, 'critical');
});

test('returning status after a full pass keeps alarm and runtime errors without unrelated warnings', async () => {
  const result = await ec2Pass('running', 'denied');
  const graph = assembleGraph(result.outputs, result.reports, scope);
  graph.reports.push({ collector:'s3', ok:false, error:'other failure', nodes:0, edges:0, durationMs:1 });
  graph.alarmObservation = { attemptedAt:graph.collectedAt, error:'No alarm access' };
  const bundle = statusFromCollection(graph);
  assert.equal(bundle.nodes['ec2-instance:i-demo'].status, 'unknown');
  assert.equal(bundle.statusObservation?.succeededAt, undefined);
  assert.match(bundle.statusObservation?.error ?? '', /AccessDenied/);
  assert.doesNotMatch(bundle.statusObservation?.error ?? '', /other failure/);
  assert.equal(bundle.alarmObservation?.error, 'No alarm access');
  assert.deepEqual(bundle.scope, scope);
});

test('running alone cannot clear an impaired check if status checks are unavailable', async () => {
  const initial = await ec2Pass('running', 'impaired');
  const graph = assembleGraph(initial.outputs, initial.reports, scope);
  const node = graph.nodes[0];
  assert.equal(node.status, 'critical');
  const lastCheck = node.props['상태 검사 확인 시각'];
  for (const check of ['denied', 'missing'] as const) {
    const result = await ec2Pass('running', check);
    const update = mergeStatus(graph, result.outputs, result.reports);
    assert.equal(node.status, 'unknown');
    assert.equal(update.nodes[node.id].status, 'unknown');
    assert.match(node.statusLabel ?? '', /미확인/);
    assert.equal(node.props['상태'], 'running');
    assert.equal(node.props['상태 검사'], null);
    assert.equal(update.nodes[node.id].props?.['마지막 상태 검사'], 'ok / impaired');
    assert.ok(lastCheck);
    assert.equal(node.props['상태 검사 확인 시각'], lastCheck);
  }
  const ok = await ec2Pass('running', 'ok');
  const update = mergeStatus(graph, ok.outputs, ok.reports);
  assert.equal(node.status, 'healthy');
  assert.equal(update.nodes[node.id].props?.['마지막 상태 검사'], null);
  assert.equal(node.props['상태 검사'], 'ok / ok');
});

test('live EC2 transitions update details and retire a stale stopped finding until a full scan', async () => {
  const initial = await ec2Pass('stopped', 'missing');
  const graph = assembleGraph(initial.outputs, initial.reports, scope);
  const node = graph.nodes[0];
  assert.equal(graph.cleanup!.findings.length, 1);
  for (const state of ['running', 'stopped']) {
    const result = await ec2Pass(state, state === 'running' ? 'ok' : 'missing');
    const update = mergeStatus(graph, result.outputs, result.reports);
    assert.equal(node.statusLabel, state);
    assert.equal(node.props['상태'], state);
    assert.equal(update.nodes[node.id].props?.['상태'], state);
    assert.equal(graph.cleanup!.findings.length, 0);
    assert.deepEqual(update.cleanup, graph.cleanup);
  }
});

test('Scheduler paginates, separates same names by group, omits payload and preserves inaccessible schedules', async () => {
  const ctx = context((name, input) => {
    if (name === 'ListSchedulesCommand') return { Schedules: [{ Name: 'daily', GroupName: input.NextToken ? 'two' : 'one', Arn: `arn:${input.NextToken ?? 'first'}` }], NextToken: input.NextToken ? undefined : 'second' };
    if (input.GroupName === 'two') throw new Error('AccessDenied');
    return { State: 'DISABLED', Target: { Arn: 'arn:target', Input: '{"password":"dummy-secret"}', RoleArn: 'arn:role' }, ScheduleExpression: 'rate(1 day)' };
  });
  const out = await schedulerCollector.run(ctx);
  assert.equal(out.nodes.length, 2);
  assert.equal(new Set(out.nodes.map((n) => n.id)).size, 2);
  assert.equal(out.nodes.find((n) => n.nativeId === 'one/daily')?.status, 'inactive');
  assert.equal(out.nodes.find((n) => n.nativeId === 'two/daily')?.status, 'unknown');
  assert.ok(!JSON.stringify(out).includes('dummy-secret'));
});

test('Transit connects available VPC attachments only', async () => {
  const out = await transitCollector.run(context((name) => name === 'DescribeTransitGatewaysCommand' ? { TransitGateways: [{ TransitGatewayId: 'tgw-1', State: 'available' }] } : { TransitGatewayAttachments: [
    { TransitGatewayId: 'tgw-1', ResourceId: 'vpc-1', ResourceType: 'vpc', State: 'available' },
    { TransitGatewayId: 'tgw-1', ResourceId: 'vpc-2', ResourceType: 'vpc', State: 'deleted' },
  ] }));
  assert.equal(out.edges.length, 1);
  assert.equal(out.edges[0].source, 'vpc:vpc-1');
});

test('ACM checks expiration and does not double collect us-east-1', async () => {
  const now = Date.UTC(2026, 0, 1);
  assert.equal(certificateStatus('ISSUED', new Date(now - 1), now), 'critical');
  assert.equal(certificateStatus('ISSUED', new Date(now + 86400000), now), 'warning');
  assert.equal(certificateStatus('ISSUED', new Date(now + 90 * 86400000), now), 'healthy');
  const ctx = context(() => { throw new Error('must not query'); });
  ctx.region = 'us-east-1';
  assert.deepEqual(await certificatesCollector('us-east-1').run(ctx), { nodes: [], edges: [] });
});

test('WAF uses global scope region and regional API stage associations resolve to API nodes', async () => {
  const ctx = context((name, input, actualRegion) => {
    if (input.Scope === 'CLOUDFRONT') assert.equal(actualRegion, 'us-east-1');
    if (name === 'ListWebACLsCommand') return { WebACLs: [{ Id: 'id', Name: 'acl', ARN: 'arn:waf' }] };
    if (name === 'GetWebACLCommand') return { WebACL: { Rules: [], DefaultAction: { Block: {} } } };
    if (name === 'ListTagsForResourceCommand') return {};
    if (name === 'ListResourcesForWebACLCommand') return { ResourceArns: input.ResourceType === 'API_GATEWAY' ? ['arn:aws:apigateway:ap-northeast-2::/restapis/api1/stages/prod'] : [] };
    throw new Error(name);
  });
  assert.equal((await wafCollector('CLOUDFRONT').run(ctx)).nodes[0].region, 'global');
  assert.equal((await wafCollector('REGIONAL').run(ctx)).edges[0].source, 'api-gateway:api1');
});

test('Cloud Map retains namespace membership with service detail', async () => {
  const out = await discoveryCollector.run(context((name) => {
    if (name === 'ListNamespacesCommand') return { Namespaces: [{ Id: 'ns-1', Name: 'example' }] };
    if (name === 'GetNamespaceCommand') return { Namespace: { Id: 'ns-1', Name: 'example' } };
    if (name === 'ListServicesCommand') return { Services: [{ Id: 'srv-1', Name: 'api' }] };
    if (name === 'GetServiceCommand') return { Service: { Id: 'srv-1', NamespaceId: 'ns-1', Name: 'api' } };
    throw new Error(name);
  }));
  assert.equal(out.nodes.length, 2);
  assert.equal(out.edges[0].source, 'cloudmap-namespace:ns-1');
  assert.equal(out.edges[0].target, 'cloudmap-service:srv-1');
});

test('OpenSearch retains list result when BatchGetCollection returns per-resource errors', async () => {
  const out = await opensearchCollector.run(context((name) => name === 'ListCollectionsCommand' ? { collectionSummaries: [{ id: 'collection1', name: 'search', status: 'ACTIVE' }] } : { collectionErrorDetails: [{ id: 'collection1', errorCode: 'AccessDenied' }] }));
  assert.equal(out.nodes[0].name, 'search');
  assert.equal(out.nodes[0].status, 'unknown');
});

test('CloudFront certificate and WAF references are attachments, not origins', () => {
  const node = (type: ResourceNode['type'], arn: string): ResourceNode => ({ id: arn, arn, type, name: arn, nativeId: arn, category: 'security', region, status: 'unknown', props: {} });
  const cf = { ...node('cloudfront', 'arn:cf'), refs: ['arn:cert', 'arn:waf'] };
  const graph = assembleGraph([{ nodes: [cf, node('acm-certificate', 'arn:cert'), node('waf-acl', 'arn:waf')], edges: [] }], [], { account, region, source: 'test' });
  assert.equal(graph.edges.length, 2);
  assert.ok(graph.edges.every((e) => e.kind === 'attached'));
});

test('a failed second rules page retains first-page evidence without complete coverage',async()=>{
 const observations:Omit<RelationCoverage,'collector'>[]=[];
 const ctx={limit:async(fn:()=>Promise<unknown>)=>fn(),log:()=>{},observe:(c:Omit<RelationCoverage,'collector'>)=>observations.push(c)} as unknown as CollectorContext;
 async function* pages(){yield {rules:['dummy-rule']};throw Object.assign(new Error('dummy denial'),{name:'AccessDenied'});}
 assert.deepEqual(await attempt(ctx,'rules:dummy',()=>collect(pages(),p=>p.rules)),['dummy-rule']);
 assert.equal(observations[0].state,'partial');assert.equal(observations[0].succeededAt,undefined);assert.equal(observations[0].errorCode,'AccessDenied');
});

test('WAF retains ordered policy summaries but never match values, headers or custom responses', async () => {
  const rules = [
    { Name: 'monitor', Priority: 70, Action: { Count: {} }, Statement: { ByteMatchStatement: {
      SearchString: 'dummy-sensitive', FieldToMatch: { SingleHeader: { Name: 'dummy-sensitive' } }, PositionalConstraint: 'EXACTLY'
    } } },
    { Name: 'managed', Priority: 10, OverrideAction: { None: {} }, Statement: { ManagedRuleGroupStatement: {
      VendorName: 'AWS', Name: 'example-group', RuleActionOverrides: [{ Name: 'size', ActionToUse: { Count: {} } }],
      ExcludedRules: [{ Name: 'legacy' }]
    } } },
    { Name: 'limit', Priority: 50, Action: { Block: { CustomResponse: { ResponseHeaders: [{ Value: 'dummy-sensitive' }] } } },
      Statement: { RateBasedStatement: { Limit: 1200, EvaluationWindowSec: 60, AggregateKeyType: 'IP',
        ScopeDownStatement: { NotStatement: { Statement: { IPSetReferenceStatement: { ARN: 'arn:aws:wafv2:region:000000000000:regional/ipset/demo-office/id' } } } }
      } } },
    { Name: 'test-group', Priority: 0, OverrideAction: { Count: {} }, Statement: { RuleGroupReferenceStatement: { ARN: 'arn:aws:wafv2:region:000000000000:regional/rulegroup/demo/id' } } }
  ];
  const ctx = context((name, input) => {
    if (name === 'ListWebACLsCommand') return { WebACLs: ['test','empty','denied'].map(id => ({ Name:id, Id:id, ARN:'arn:'+id })) };
    if (name === 'GetWebACLCommand') {
      if (input.Id === 'denied') throw new Error('denied');
      return { WebACL: { Rules: input.Id === 'test' ? rules : [], DefaultAction: { Allow: {} } } };
    }
    return {};
  });
  const { nodes } = await wafCollector('CLOUDFRONT').run(ctx);
  const summary = nodes.find(n => n.name === 'test')!.wafRules;
  assert.deepEqual(summary?.map(r => [r.priority, r.action]), [[0,'GROUP_COUNT'],[10,'GROUP'],[50,'BLOCK'],[70,'COUNT']]);
  assert.deepEqual(summary?.[1].overrides, [{name:'size',action:'COUNT'},{name:'legacy',action:'COUNT'}]);
  assert.match(summary![2].condition, /1200.*60.*NOT.*demo-office/);
  assert.ok(!JSON.stringify(nodes).includes('dummy-sensitive'));
  assert.deepEqual(nodes.find(n => n.name === 'empty')!.wafRules, []);
  assert.equal(nodes.find(n => n.name === 'denied')!.wafRules, undefined);
});


test('REST links can distinguish an enabled default endpoint from a custom-domain-only API', async () => {
  const ctx = context((name) => {
    if (name === 'GetRestApisCommand') return {items:[{id:'enabled'},{id:'custom',disableExecuteApiEndpoint:true}]};
    if (name === 'GetStagesCommand') return {item:[{stageName:'prod'}]};
    return {};
  });
  const { nodes } = await edgeCollector.run(ctx);
  assert.equal(nodes.find(n=>n.nativeId==='enabled')?.props['기본 엔드포인트 사용'],true);
  assert.equal(nodes.find(n=>n.nativeId==='custom')?.props['기본 엔드포인트 사용'],false);
});

test('stage associations survive when WAF cannot list resources and a failed stage read stays unknown', async () => {
  const ctx = context((name, input) => {
    if (name === 'GetRestApisCommand') return {items:[{id:'api'},{id:'denied'}]};
    if (name === 'GetStagesCommand' && input.restApiId === 'denied') throw new Error('denied');
    if (name === 'GetStagesCommand') return {item:[{stageName:'prod',webAclArn:'arn:demo'},{stageName:'test'}]};
    return {};
  });
  const result = await edgeCollector.run(ctx);
  assert.equal(result.nodes.find(n=>n.nativeId === 'denied')?.wafStages,undefined);
  assert.deepEqual(result.nodes.find(n=>n.nativeId === 'api')?.wafStages?.map(s=>[s.name,s.webAclArn]),[['prod','arn:demo'],['test',undefined]]);
  assert.ok(result.edges.some(e => e.source === 'api-gateway:api' && e.kind === 'attached' && e.target === 'waf-acl:arn:demo'));
});

test('EBS on EC2 only reports an encryption gap for a confirmed false value', async () => {
  const ids = ['all','some','unknown'];
  const ctx = context(name => {
    if (name === 'DescribeInstancesCommand') return { Reservations:[{ Instances:ids.map(InstanceId=>({InstanceId})) }] };
    if (name === 'DescribeVolumesCommand') return { Volumes:ids.map((InstanceId,i)=>({
      VolumeId:'vol-'+i, Encrypted:[true,false,undefined][i], Size:32, Tags:[{Key:'Name',Value:'demo-data'}],
      Attachments:[{InstanceId,State:'attached',Device:'/dev/sdf'}]
    })) };
    return {};
  });
  const {nodes} = await ec2Collector.run(ctx);
  assert.deepEqual(ids.map(id=>nodes.find(n=>n.nativeId===id)?.props['연결 EBS 암호화']),[true,false,null]);
  assert.equal(nodes.find(n=>n.nativeId==='some')?.props['미암호화 EBS'],'vol-1');
  assert.deepEqual(nodes.flatMap(n=>n.unencryptedVolumes ?? []), [
    {id:'vol-1',name:'demo-data',sizeGiB:32,device:'/dev/sdf'}
  ]);
});

test('S3 does not interpret a partial response without an explicit false as missing protection', async () => {
  const ctx = context(name => {
    if (name === 'ListBucketsCommand') return {Buckets:[{Name:'demo',BucketRegion:region}]};
    if (name === 'GetPublicAccessBlockCommand') return {PublicAccessBlockConfiguration:{BlockPublicAcls:true}};
    return {};
  });
  assert.equal((await s3Collector.run(ctx)).nodes[0].props['퍼블릭 액세스 차단'],null);
});

test('WAF association completeness requires every ACL on every page for each resource type', async () => {
  const observed = new Map<string,string>();
  const ctx = context((name, input) => {
    if (name === 'ListWebACLsCommand') {
      const id = input.NextMarker ?? 'first';
      return { WebACLs: [{Id:id,Name:id,ARN:'arn:'+id}], NextMarker:id === 'first' ? 'second' : undefined };
    }
    if (name === 'ListResourcesForWebACLCommand') {
      if (input.ResourceType === 'APPSYNC' && input.WebACLArn === 'arn:second') throw new Error('denied');
      if (input.ResourceType === 'API_GATEWAY' && input.WebACLArn === 'arn:first') return {};
      return {ResourceArns:[]};
    }
    return {};
  });
  ctx.observe = c => observed.set(c.key,c.state);
  await wafCollector('REGIONAL').run(ctx);
  assert.equal(observed.get('waf:associations:APPLICATION_LOAD_BALANCER'),'complete');
  assert.equal(observed.get('waf:associations:APPSYNC'),'partial');
  assert.equal(observed.get('waf:associations:API_GATEWAY'),'partial');
});
