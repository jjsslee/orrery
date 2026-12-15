/**
 * Elastic Load Balancing v2: ALB/NLB/GWLB, target groups and target health.
 *   lb → vpc (containment), lb → security group (attached),
 *   lb → target group (targets), target group → instance/lambda/alb (targets)
 * IP targets are left to the ECS collector, which knows service ↔ target group.
 * Tags come from DescribeTags, 20 ARNs per call.
 */
import {
  ElasticLoadBalancingV2Client,
  DescribeTagsCommand,
  DescribeTargetHealthCommand,
  paginateDescribeListeners,
  paginateDescribeRules,
  paginateDescribeLoadBalancers,
  paginateDescribeTargetGroups,
  type TargetHealthDescription,
} from '@aws-sdk/client-elastic-load-balancing-v2';
import type { CleanupDiscovery, ResourceEdge, ResourceNode, Status } from '@orrery/shared';
import type { Collector, CollectorContext } from './types.ts';
import { arnName, edge, iso, nid, statusFromState, tagsToRecord } from './ids.ts';
import { attempt, chunk, collect } from './util.ts';

import { ruleLabel } from './relationships.ts';
import { observeCleanup } from '../cleanup/observe.ts';

interface HealthSummary { healthy: number; total: number }

function targetStatus(state?: string): Status {
  switch (state) {
    case 'healthy': return 'healthy';
    case 'unhealthy': return 'critical';
    case 'draining':
    case 'initial': return 'warning';
    case 'unused':
    case 'unavailable': return 'inactive';
    default: return 'unknown';
  }
}

function summarise(health: TargetHealthDescription[]): HealthSummary {
  const live = health.filter((h) => h.TargetHealth?.State !== 'draining');
  return { healthy: live.filter((h) => h.TargetHealth?.State === 'healthy').length, total: live.length };
}

function statusFromHealth(s: HealthSummary, fallback: Status): Status {
  if (s.total === 0) return fallback;
  if (s.healthy === 0) return 'critical';
  if (s.healthy < s.total) return 'warning';
  return 'healthy';
}

async function run(ctx: CollectorContext) {
  const elb = ctx.clients.get(ElasticLoadBalancingV2Client);
  const nodes: ResourceNode[] = [];
  const cleanup: CleanupDiscovery = { facts: [], coverage: [] };
  const edges: ResourceEdge[] = [];

  const [lbs, listedGroups] = await Promise.all([
    collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers),
    observeCleanup(cleanup, 'empty-target-group', 'DescribeTargetGroups', () => collect(paginateDescribeTargetGroups({ client: elb }, {}), (p) => p.TargetGroups)),
  ]);

  const tracked = ctx.statusGraph && new Set(ctx.statusGraph.nodes.filter(n => n.type === 'target-group').map(n => n.nativeId));
  const tgs = tracked ? listedGroups.filter(tg => tg.TargetGroupArn && tracked.has(tg.TargetGroupArn)) : listedGroups;
  // Match fresh health to every existing weighted rule without overwriting the cached rule definitions.
  if (ctx.statusGraph) {
    for (const e of ctx.statusGraph.edges) {
      if (e.kind === 'targets' && e.source.startsWith('load-balancer:') && e.target.startsWith('target-group:')) {
        edges.push({ id: e.id, source: e.source, target: e.target, kind: e.kind });
      }
    }
  }

  const listenerArns = new Map<string, string[]>();
  const ruleSummaries = new Map<string, string[]>();
  const listenerSummary = new Map<string, string[]>();
  const tgHealth = new Map<string, TargetHealthDescription[]>();
  const tagsByArn = new Map<string, Record<string, string> | undefined>();
  const taggable = ctx.statusGraph ? [] : [...lbs.map((lb) => lb.LoadBalancerArn), ...tgs.map((tg) => tg.TargetGroupArn)].filter((a): a is string => Boolean(a));
  await Promise.all([
    ...chunk(taggable, 20).map(async (batch) => {
      const res = await attempt(ctx, 'elb tags', () => elb.send(new DescribeTagsCommand({ ResourceArns: batch })));
      for (const d of res?.TagDescriptions ?? []) if (d.ResourceArn) tagsByArn.set(d.ResourceArn, tagsToRecord(d.Tags));
    }),
    ...(ctx.statusGraph ? [] : lbs).map(async (lb) => {
      if (!lb.LoadBalancerArn) return;
      const listeners = await attempt(ctx, `elb listeners ${lb.LoadBalancerName}`, () =>
        collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: lb.LoadBalancerArn }), (p) => p.Listeners),
      );
      const summaries: string[] = [];
      for (const listener of listeners ?? []) {
        const rules = lb.Type === 'application' && listener.ListenerArn
          ? await attempt(ctx, `elb listener rules ${listener.ListenerArn}`, () => collect(paginateDescribeRules({ client: elb }, { ListenerArn: listener.ListenerArn }), p => p.Rules))
          : [{ IsDefault: true, Actions: listener.DefaultActions }];
        for (const rule of rules ?? []) {
          const condition = `${listener.Protocol}:${listener.Port} · ${ruleLabel(rule)}`;
          summaries.push(`${condition} · ${JSON.stringify((rule.Actions ?? []).map(a => ({ type: a.Type, order: a.Order, forward: a.ForwardConfig, targetGroup: a.TargetGroupArn, redirect: a.RedirectConfig, fixedResponse: a.FixedResponseConfig ? { statusCode: a.FixedResponseConfig.StatusCode, contentType: a.FixedResponseConfig.ContentType } : undefined })))}`);
          for (const action of rule.Actions ?? []) {
            if (action.Type !== 'forward') continue;
            const destinations = action.ForwardConfig?.TargetGroups ?? (action.TargetGroupArn ? [{ TargetGroupArn: action.TargetGroupArn }] : []);
            for (const dest of destinations) if (dest.TargetGroupArn) edges.push(edge('targets', nid('load-balancer', lb.LoadBalancerArn!), nid('target-group', dest.TargetGroupArn), { label: `${condition} · weight=${dest.Weight ?? '기본'}`, configurationId: `rule|${rule.RuleArn ?? listener.ListenerArn + ':default'}|${action.Order ?? 0}|${dest.TargetGroupArn}`, evidence: [{ partition: lb.Type === 'application' ? `elb listener rules ${listener.ListenerArn}` : `elb listeners ${lb.LoadBalancerName}`, collector: 'elb', operation: lb.Type === 'application' ? 'DescribeRules' : 'DescribeListeners', owner: listener.ListenerArn, method: 'configuration' }], props: { 근거: 'listener rule', '동작 순서': action.Order ?? null, conditions: JSON.stringify(rule.Conditions ?? []), priority: rule.Priority ?? 'default', isDefault: rule.IsDefault ?? false, weight: dest.Weight ?? null, listener: listener.ListenerArn ?? null, actions: JSON.stringify((rule.Actions ?? []).map(a => ({type:a.Type,order:a.Order,targetGroup:a.TargetGroupArn,forward:a.ForwardConfig,redirect:a.RedirectConfig,fixedStatus:a.FixedResponseConfig?.StatusCode}))) } }));
          }
        }
        for (const certificate of listener.Certificates ?? []) {
          if (certificate.CertificateArn) edges.push(edge('attached', nid('load-balancer', lb.LoadBalancerArn), nid('acm-certificate', certificate.CertificateArn)));
        }
      }
      ruleSummaries.set(lb.LoadBalancerArn, summaries);
      if (listeners) listenerArns.set(lb.LoadBalancerArn, listeners.flatMap(l => l.ListenerArn ? [l.ListenerArn] : []));
      if (listeners) listenerSummary.set(lb.LoadBalancerArn, listeners.map((l) => `${l.Protocol ?? '?'}:${l.Port ?? '?'}`));
    }),
    ...tgs.map(async (tg) => {
      if (!tg.TargetGroupArn) return;
      const res = await attempt(ctx, `elb target health ${tg.TargetGroupName}`, () =>
        observeCleanup(cleanup, 'empty-target-group', 'DescribeTargetHealth', () => elb.send(new DescribeTargetHealthCommand({ TargetGroupArn: tg.TargetGroupArn })), nid('target-group', tg.TargetGroupArn!)),
      );
      if (res) {
        tgHealth.set(tg.TargetGroupArn, res.TargetHealthDescriptions ?? []);
        cleanup.facts.push({ resourceId: nid('target-group', tg.TargetGroupArn), ruleId: 'empty-target-group', registeredTargets: (res.TargetHealthDescriptions ?? []).length, loadBalancers: tg.LoadBalancerArns?.length ?? 0 });
      }
    }),
  ]);

  const lbHealth = new Map<string, HealthSummary>();
  for (const tg of tgs) {
    if (!tg.TargetGroupArn) continue;
    const arn = tg.TargetGroupArn;
    const health = tgHealth.get(arn) ?? [];
    const summary = summarise(health);
    const known = tgHealth.has(arn);
    const status: Status = !known ? 'unknown' : summary.total === 0 ? 'inactive' : statusFromHealth(summary, 'unknown');
    const statusLabel = !known ? '헬스 미확인' : summary.total === 0 ? '타깃 없음' : `${summary.healthy}/${summary.total} 정상`;
    nodes.push({
      id: nid('target-group', arn),
      type: 'target-group',
      category: 'network',
      name: tg.TargetGroupName ?? arnName(arn),
      nativeId: arn,
      arn,
      region: ctx.region,
      parentId: tg.VpcId ? nid('vpc', tg.VpcId) : undefined,
      status,
      statusLabel,
      props: {
        '프로토콜/포트': tg.Protocol ? `${tg.Protocol}:${tg.Port ?? '-'}` : null,
        '타깃 유형': tg.TargetType ?? null,
        '헬스체크 경로': tg.HealthCheckPath ?? null,
        헬스체크: tg.HealthCheckProtocol ? `${tg.HealthCheckProtocol}:${tg.HealthCheckPort ?? 'traffic-port'} / ${tg.HealthCheckIntervalSeconds ?? '-'}s` : null,
        '정상/전체': known ? `${summary.healthy}/${summary.total}` : null,
        '로드밸런서 수': tg.LoadBalancerArns?.length ?? 0,
        _applicationLoadBalancers: JSON.stringify((tg.LoadBalancerArns ?? []).filter(a => lbs.some(lb => lb.LoadBalancerArn === a && lb.Type === 'application'))),
        'IP 유형': tg.IpAddressType ?? null,
      },
      tags: tagsByArn.get(arn),
    });
    for (const lbArn of tg.LoadBalancerArns ?? []) {
      const configured = edges.filter(e => e.source === nid('load-balancer', lbArn) && e.target === nid('target-group', arn));
      if (configured.length) for (const e of configured) e.status = status;
      else edges.push(edge('targets', nid('load-balancer', lbArn), nid('target-group', arn), { status, label: 'TG 연결 · 전달 조건 미확인' }));
      const cur = lbHealth.get(lbArn) ?? { healthy: 0, total: 0 };
      cur.healthy += summary.healthy;
      cur.total += summary.total;
      lbHealth.set(lbArn, cur);
    }
    for (const h of health) {
      const id = h.Target?.Id;
      if (!id) continue;
      let targetId: string | undefined;
      if (tg.TargetType === 'instance' || id.startsWith('i-')) targetId = nid('ec2-instance', id);
      else if (tg.TargetType === 'lambda' || id.includes(':lambda:')) targetId = nid('lambda', arnName(id));
      else if (tg.TargetType === 'alb' || id.includes(':loadbalancer/')) targetId = nid('load-balancer', id);
      if (!targetId && tg.TargetType === 'ip') {
        // A registered IP is a proven endpoint, not necessarily an EC2/ECS resource
        // in the target group's VPC (it may be routed from another network).
        const nativeId = `${arn}/${id}:${h.Target?.Port ?? ''}`;
        targetId = nid('ip-target', nativeId);
        nodes.push({ id: targetId, nativeId, type: 'ip-target', category: 'network', name: `${id}:${h.Target?.Port ?? '?'}`, region: ctx.region,
          status: targetStatus(h.TargetHealth?.State), statusLabel: h.TargetHealth?.State,
          props: { 주소: id, 포트: h.Target?.Port ?? null, '소속 설명': '등록 주소만 확인 · 실제 자원과 VPC는 미확인', '타깃 그룹': tg.TargetGroupName ?? arn } });
      }
      if (!targetId) continue;
      edges.push(
        edge('targets', nid('target-group', arn), targetId, {
          label: h.Target?.Port != null ? String(h.Target.Port) : undefined,
          evidence: [{partition: `elb target health ${tg.TargetGroupName}`,collector:'elb',operation:'DescribeTargetHealth',owner:arn,method:'configuration'}],
          status: targetStatus(h.TargetHealth?.State),
          props: { 상태: h.TargetHealth?.State ?? null, 사유: h.TargetHealth?.Reason ?? null },
        }),
      );
    }
  }

  for (const lb of lbs) {
    if (!lb.LoadBalancerArn) continue;
    const arn = lb.LoadBalancerArn;
    const state = lb.State?.Code ?? 'unknown';
    const base: Status = state === 'active' ? 'healthy' : state === 'active_impaired' ? 'warning' : statusFromState(state);
    const agg = lbHealth.get(arn);
    const status: Status = agg && base === 'healthy' ? statusFromHealth(agg, base) : base;
    const listeners = listenerSummary.get(arn);
    nodes.push({
      id: nid('load-balancer', arn),
      type: 'load-balancer',
      category: 'network',
      name: lb.LoadBalancerName ?? arnName(arn),
      nativeId: arn,
      arn,
      region: ctx.region,
      parentId: lb.VpcId ? nid('vpc', lb.VpcId) : undefined,
      status,
      statusLabel: agg && agg.total > 0 ? `${agg.healthy}/${agg.total} 정상` : state,
      props: {
        유형: lb.Type ?? null,
        스킴: lb.Scheme ?? null,
        DNS: lb.DNSName ?? null,
        상태: state,
        가용영역: (lb.AvailabilityZones ?? []).map((z) => z.ZoneName).filter(Boolean).join(', ') || null,
        리스너: listeners ? `${listeners.length}개${listeners.length ? ` (${listeners.join(', ')})` : ''}` : null,
        'IP 유형': lb.IpAddressType ?? null,
        생성: iso(lb.CreatedTime),
        _lbType: lb.Type ?? 'application',
        '리스너 규칙·동작': ruleSummaries.get(arn)?.join('\n') ?? null,
        _listenerArns: listenerArns.get(arn)?.join(',') ?? null,
      },
      tags: tagsByArn.get(arn),
    });
    for (const sg of lb.SecurityGroups ?? []) edges.push(edge('attached', nid('load-balancer', arn), nid('security-group', sg)));
  }

  return { nodes, edges, cleanup };
}

export const elbCollector: Collector = { name: 'elb', label: 'ELB·타깃 그룹', run };
