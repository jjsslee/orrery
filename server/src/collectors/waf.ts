import { WAFV2Client, GetWebACLCommand, ListResourcesForWebACLCommand, ListWebACLsCommand, ListTagsForResourceCommand, type WebACLSummary, type Tag, type ListWebACLsCommandOutput, type ListTagsForResourceCommandOutput } from '@aws-sdk/client-wafv2';
import type { Collector } from './types.ts';
import type { Rule, RuleAction, Statement } from '@aws-sdk/client-wafv2';
import type { ResourceNode, ResourceEdge, WafRule } from '@orrery/shared';
import { nid, edge, tagsToRecord } from './ids.ts';
import { attempt } from './util.ts';

function action(value?: RuleAction): WafRule['action'] {
  if (value?.Allow) return 'ALLOW';
  if (value?.Block) return 'BLOCK';
  if (value?.Count) return 'COUNT';
  if (value?.Captcha) return 'CAPTCHA';
  if (value?.Challenge) return 'CHALLENGE';
  return 'UNKNOWN';
}

// Project structured fields only. ByteMatch and regex literals, custom headers, tokens and bodies can be sensitive.
function condition(s?: Statement): string {
  if (!s) return '—';
  const name = (arn?: string) => arn?.split('/').at(-2) || '—';
  const nested = (child?: Statement) => child ? ` AND (${condition(child)})` : '';
  if (s.AndStatement) return `(${s.AndStatement.Statements?.map(condition).join(' AND ') || '—'})`;
  if (s.OrStatement) return `(${s.OrStatement.Statements?.map(condition).join(' OR ') || '—'})`;
  if (s.NotStatement) return `NOT (${condition(s.NotStatement.Statement)})`;
  const managed = s.ManagedRuleGroupStatement;
  if (managed) return `${managed.VendorName} · ${managed.Name}${managed.Version ? ' · ' + managed.Version : ''}${nested(managed.ScopeDownStatement)}`;
  if (s.RuleGroupReferenceStatement) return `Rule group · ${name(s.RuleGroupReferenceStatement.ARN)}`;
  if (s.IPSetReferenceStatement) return `IP Set · ${name(s.IPSetReferenceStatement.ARN)}${s.IPSetReferenceStatement.IPSetForwardedIPConfig ? ' (forwarded IP)' : ''}`;
  if (s.GeoMatchStatement) return `Geo · ${s.GeoMatchStatement.CountryCodes?.join(', ') || '—'}`;
  const rate = s.RateBasedStatement;
  if (rate) return `Rate · ${rate.AggregateKeyType} · ${rate.Limit} / ${rate.EvaluationWindowSec ?? 300}s${nested(rate.ScopeDownStatement)}`;
  if (s.RegexPatternSetReferenceStatement) return `Regex set · ${name(s.RegexPatternSetReferenceStatement.ARN)}`;
  const match = s.ByteMatchStatement ?? s.RegexMatchStatement ?? s.SizeConstraintStatement ?? s.SqliMatchStatement ?? s.XssMatchStatement;
  const kind = Object.keys(s).find(key => key.endsWith('Statement') && s[key as keyof Statement])?.replace(/Statement$/, '') ?? '—';
  const field = Object.entries(match?.FieldToMatch ?? {}).find(([,v]) => v != null)?.[0];
  return [kind, field, s.ByteMatchStatement?.PositionalConstraint, s.SizeConstraintStatement?.ComparisonOperator, s.SizeConstraintStatement?.Size].filter(v => v != null).join(' · ');
}

function summarizeRule(rule: Rule): WafRule {
  const group = rule.Statement?.ManagedRuleGroupStatement ?? rule.Statement?.RuleGroupReferenceStatement;
  const overrides = [
    ...(group?.RuleActionOverrides ?? []).map(r => ({ name: r.Name ?? '—', action: action(r.ActionToUse) })),
    ...(group?.ExcludedRules ?? []).map(r => ({ name: r.Name ?? '—', action: 'COUNT' as const })),
  ];
  return {
    name: rule.Name ?? '—', priority: rule.Priority ?? null, condition: condition(rule.Statement),
    action: rule.OverrideAction?.Count ? 'GROUP_COUNT' : rule.OverrideAction?.None ? 'GROUP' : action(rule.Action),
    overrides: overrides.length ? overrides : undefined,
  };
}

export function wafCollector(scope: 'REGIONAL' | 'CLOUDFRONT'): Collector {
  return { name: scope === 'REGIONAL' ? 'waf' : 'waf-edge', label: scope === 'REGIONAL' ? 'WAF' : 'WAF (CloudFront)',
    async run(ctx) {
      const client = ctx.clients.get(WAFV2Client, scope === 'CLOUDFRONT' ? 'us-east-1' : ctx.region);
      const summaries: WebACLSummary[] = [];
      const types = ['APPLICATION_LOAD_BALANCER', 'API_GATEWAY', 'APPSYNC'] as const;
      const incomplete = new Set<string>();
      let marker: string | undefined;
      do {
        const page: ListWebACLsCommandOutput = await client.send(new ListWebACLsCommand({ Scope: scope, NextMarker: marker, Limit: 100 }));
        if (!page.WebACLs) types.forEach(type => incomplete.add(type));
        summaries.push(...(page.WebACLs ?? []));
        marker = page.NextMarker;
      } while (marker);
      const nodes: ResourceNode[] = [];
      const edges: ResourceEdge[] = [];
      await Promise.all(summaries.map(async (s) => {
        if (!s.ARN || !s.Id || !s.Name) { types.forEach(type => incomplete.add(type)); return; }
        const arn = s.ARN;
        const [detail, tags] = await Promise.all([
          attempt(ctx, `waf ${s.Name}`, () => client.send(new GetWebACLCommand({ Scope: scope, Id: s.Id!, Name: s.Name! }))),
          attempt(ctx, `waf tags ${s.Name}`, async () => {
            const all: Tag[] = [];
            let next: string | undefined;
            do {
              const page: ListTagsForResourceCommandOutput = await client.send(new ListTagsForResourceCommand({ ResourceARN: arn, NextMarker: next, Limit: 100 }));
              all.push(...(page.TagInfoForResource?.TagList ?? []));
              next = page.NextMarker;
            } while (next);
            return all;
          }),
        ]);
        const d = detail?.WebACL;
        nodes.push({ id: nid('waf-acl', arn), type: 'waf-acl', category: 'security', name: s.Name, nativeId: arn, arn,
          wafRules: d?.Rules?.map(summarizeRule).sort((a,b) => (a.priority ?? Infinity) - (b.priority ?? Infinity)),
          region: scope === 'CLOUDFRONT' ? 'global' : ctx.region, status: 'unknown', statusLabel: d ? undefined : '상세 미수집',
          props: { 범위: scope, '규칙 수': d?.Rules?.length ?? null, '기본 동작': d?.DefaultAction?.Allow ? 'ALLOW' : d?.DefaultAction?.Block ? 'BLOCK' : null }, tags: tagsToRecord(tags) });
        if (scope === 'REGIONAL') {
          await Promise.all(types.map(async (ResourceType) => {
            const resources = await attempt(ctx, `waf associations ${s.Name} ${ResourceType}`, () => client.send(new ListResourcesForWebACLCommand({ WebACLArn: arn, ResourceType })));
            if (!resources?.ResourceArns) incomplete.add(ResourceType);
            for (const resource of resources?.ResourceArns ?? []) {
              const api = resource.match(/\/restapis\/([^/]+)\/stages\//);
              const app = resource.match(/:apis\/([^/]+)/);
              const source = ResourceType === 'APPLICATION_LOAD_BALANCER' ? nid('load-balancer', resource)
                : api ? nid('api-gateway', api[1]) : app ? nid('appsync-api', app[1]) : undefined;
              if (source) edges.push(edge('attached', source, nid('waf-acl', arn)));
              else incomplete.add(ResourceType);
            }
          }));
        }
      }));
      // Absence is meaningful only after every ACL association list for this resource type succeeded.
      if (scope === 'REGIONAL') for (const type of types) {
        const at = new Date().toISOString();
        ctx.observe?.({ key: `waf:associations:${type}`, operation: 'ListResourcesForWebACL',
          state: incomplete.has(type) ? 'partial' : 'complete', attemptedAt: at, succeededAt: incomplete.has(type) ? undefined : at });
      }
      return { nodes, edges };
    },
  };
}
