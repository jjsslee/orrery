import type { ResourceGraph, ResourceNode, ResourceType } from '@orrery/shared';
import { uiText } from '../i18n';

export const securityGroups = ['WAF 연결', 'WAF 정책', '보안 그룹', 'ACM 인증서', '데이터', 'IAM · KMS'] as const;
export type SecurityState = 'gap' | 'review' | 'unknown' | 'observed';
export interface SecurityRow {
  node: ResourceNode;
  group: typeof securityGroups[number];
  state: SecurityState;
  summary: string;
  reason: string;
  stage?: string;
  policies?: ResourceNode[];
  endpoints?: string[];
}

// Only link AWS service addresses from the corresponding resource, never a
// display name, tag, arbitrary origin, or guessed API route.
function endpoints(node: ResourceNode, stage?: string): string[] {
  const { props: p, type, nativeId, region } = node;
  const value = type === 'cloudfront' ? p['도메인'] : type === 'load-balancer' ? p.DNS : p['엔드포인트'];
  if (typeof value !== 'string' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)) return [];
  const host = value.toLowerCase();
  const suffix = region.startsWith('cn-') ? 'amazonaws.com.cn' : 'amazonaws.com';
  switch (type) {
    case 'api-gateway':
      if (!stage || !/^[a-zA-Z0-9_-]{1,128}$/.test(stage) || p['기본 엔드포인트 사용'] === false) return [];
      return host === `${nativeId}.execute-api.${region}.${suffix}` ? [`https://${host}/${stage}`] : [];
    case 'cloudfront':
      return /^[a-z0-9-]+\.cloudfront\.(net|cn)$/.test(host) ? [`https://${host}/`] : [];
    case 'appsync-api':
      return host.endsWith(`.appsync-api.${region}.${suffix}`) ? [`https://${host}/graphql`] : [];
    case 'load-balancer': {
      if (!host.endsWith(`.${region}.elb.${suffix}`) && !host.endsWith(`.elb.${region}.${suffix}`)) return [];
      const urls: string[] = [];
      for (const [,protocol,port] of String(p['리스너']).matchAll(/\b(HTTPS?):(\d+)\b/g)) {
        if (Number(port) > 0 && Number(port) <= 65535) urls.push(new URL(`${protocol}://${host}:${port}`).href);
      }
      return urls;
    }
    default: return [];
  }
}

const checkTypes = new Set<ResourceType>(['waf-acl','security-group','acm-certificate','iam-role','kms-key',
  's3-bucket','rds-instance','rds-cluster','efs','ebs-volume','ec2-instance','cloudfront','load-balancer','api-gateway','appsync-api']);

export function securityRows(graph: ResourceGraph, onlyId?: string): SecurityRow[] {
  const rows: SecurityRow[] = [];
  const byId = new Map(graph.nodes.map(n => [n.id,n]));
  const policies = new Map<string, ResourceNode[]>();
  const upstream = new Map<string, Array<{source:ResourceNode;stage?:string}>>();
  for (const e of graph.edges) {
    const target = byId.get(e.target), source = byId.get(e.source);
    if (e.kind === 'attached' && target?.type === 'waf-acl') {
      const list = policies.get(e.source) ?? [];
      if (!list.includes(target)) list.push(target);
      policies.set(e.source,list);
    }
    if (e.kind === 'origin' && source?.type === 'cloudfront' && source.props.WAF === true && source.props['활성화'] === true) {
      // A fixed /stage prefix on a REST origin only describes that stage. An ambiguous path needs review.
      const prefix = String(e.props?.originPath ?? '').match(/^\/([^/]+)/)?.[1];
      const stage = target?.wafStages?.find(s => s.name === prefix)?.name;
      const origins = upstream.get(e.target) ?? [];
      origins.push({source,stage});
      upstream.set(e.target,origins);
    }
  }
  const complete = new Set(graph.coverage?.filter(c => c.collector === 'waf' && c.state === 'complete').map(c => c.key));
  const known = (type: string) => complete.has('waf:associations:' + type) && !graph.collectionBudget?.exhausted;
  const at = Date.parse(graph.collectedAt);
  for (const node of graph.nodes) {
    if ((onlyId && node.id !== onlyId) || !checkTypes.has(node.type)) continue;
    const p = node.props, attached = policies.get(node.id) ?? [];
    const add = (group: SecurityRow['group'], state: SecurityState, summary: string, reason: string) =>
      rows.push({ node, group, state, summary, reason });
    const entry = (eligible: boolean | null, connected: boolean | null, reason: string, stage?: string, acls = attached) => {
      const origin = upstream.get(node.id)?.find(o => !o.stage || o.stage === stage);
      const record = (state: SecurityState, summary: string, why: string) =>
        rows.push({node, group:'WAF 연결', state, summary, reason:why, stage, policies:acls,
          endpoints: eligible ? endpoints(node,stage) : []});
      if (connected) {
        record('observed', uiText('WAF 연결'), acls.map(a => a.name).join(', ') || uiText('연결 확인 · Web ACL 상세 미수집'));
      } else if (eligible === false) {
        record('observed', uiText('점검 대상 제외'), reason);
      } else if (connected == null || eligible == null) {
        record('unknown', uiText('WAF 미확인'), eligible == null ? uiText('공개 범위 또는 배포 정보 미확인') : uiText('WAF 연결 조회가 불완전합니다.'));
      } else if (origin) {
        record('review', uiText('앞단 WAF 검토'), uiText`${origin.source.name}에 WAF가 있습니다. 이 경로의 보호 범위와 직접 연결 필요성을 확인하세요.`);
      } else {
        record('gap', uiText('WAF 미연결'), reason);
      }
    };
    switch (node.type) {
      case 'cloudfront': {
        const enabled = p['활성화'];
        entry(typeof enabled === 'boolean' ? enabled : null, attached.length ? true : typeof p.WAF === 'boolean' ? p.WAF : null,
          enabled ? uiText('활성 CloudFront 배포에 Web ACL이 없습니다.') : uiText('비활성 배포'));
        break;
      }
      case 'load-balancer': {
        if (p['유형'] !== 'application') break;
        const scheme = p['스킴'];
        entry(scheme === 'internet-facing' ? true : scheme === 'internal' ? false : null,
          attached.length ? true : known('APPLICATION_LOAD_BALANCER') ? false : null,
          scheme === 'internal' ? uiText('내부 ALB') : uiText('인터넷용 ALB에 직접 연결된 Web ACL이 없습니다.'));
        break;
      }
      case 'appsync-api': {
        if (p._apiKind !== 'graphql') break;
        const visibility = p['가시성'];
        entry(visibility === 'GLOBAL' ? true : visibility === 'PRIVATE' ? false : null,
          attached.length ? true : known('APPSYNC') ? false : null,
          visibility === 'PRIVATE' ? uiText('비공개 GraphQL API') : uiText('공개 GraphQL API에 Web ACL이 없습니다.'));
        break;
      }
      case 'api-gateway': {
        if (p['유형'] !== 'REST') break;
        const endpoint = p['엔드포인트 유형'];
        const eligible = endpoint === 'PRIVATE' ? false : endpoint === 'REGIONAL' || endpoint === 'EDGE' ? true : null;
        if (!node.wafStages) {
          entry(eligible === false ? false : null, null, uiText('비공개 REST API'));
        } else if (!node.wafStages.length) {
          entry(false, false, uiText('배포된 스테이지 없음'));
        } else {
          const consistent = attached.every(a => node.wafStages!.some(s => s.webAclArn === a.arn));
          for (const stage of node.wafStages) {
            const acl = stage.webAclArn ? byId.get('waf-acl:' + stage.webAclArn) : undefined;
            entry(eligible, stage.webAclArn ? true : consistent && known('API_GATEWAY') ? false : null,
              eligible === false ? uiText('비공개 REST API') : uiText('공개 REST API 스테이지에 Web ACL이 없습니다.'),
              stage.name, acl ? [acl] : []);
          }
        }
        break;
      }
      case 'waf-acl': {
        const count = node.wafRules?.length;
        const action = p['기본 동작'];
        const emptyAllow = count === 0 && action === 'ALLOW';
        add('WAF 정책', count == null || !action ? 'unknown' : emptyAllow ? 'review' : 'observed',
          count == null ? uiText('규칙 미수집') : uiText`규칙 ${count}개 · 기본 ${action ?? '—'}`,
          emptyAllow ? uiText('규칙이 없고 기본 동작이 허용입니다.') : String(p['범위'] ?? '—'));
        break;
      }
      case 'security-group': {
        const open = p['인터넷 개방'];
        add('보안 그룹', open == null ? 'unknown' : open ? 'review' : 'observed',
          open == null ? uiText('미확인') : open ? uiText('전체 IP 허용') : uiText('전체 IP 허용 없음'),
          open ? uiText('모든 IPv4 또는 IPv6 주소를 허용하는 인바운드 규칙이 있습니다.') : uiText`인바운드 규칙 ${p['인바운드 규칙 수'] ?? '—'}개`);
        break;
      }
      case 'acm-certificate': {
        const status = node.baseStatusLabel ?? node.statusLabel;
        const expiry = Date.parse(String(p['만료'] ?? ''));
        const days = Math.ceil((expiry - at) / 86400000);
        const invalid = ['EXPIRED','REVOKED','FAILED'].includes(status ?? '');
        const review = invalid || days <= 30;
        add('ACM 인증서', review ? 'review' : !Number.isFinite(days) || status !== 'ISSUED' ? 'unknown' : 'observed',
          invalid ? status! : !Number.isFinite(days) ? uiText('만료일 미확인') : expiry <= at ? uiText('만료됨') : uiText`만료 ${days}일 전`,
          p['사용 중'] == null ? uiText('사용 여부 미확인') : p['사용 중'] ? uiText('사용 중') : uiText('사용 중 아님'));
        break;
      }
      case 's3-bucket': {
        const blocked = p['퍼블릭 액세스 차단'];
        add('데이터', blocked == null ? 'unknown' : blocked ? 'observed' : 'gap',
          blocked == null ? uiText('차단 설정 미확인') : blocked ? uiText('퍼블릭 액세스 차단') : uiText('차단 설정 미완료'),
          blocked === false ? uiText('버킷 차단 옵션 중 하나 이상이 꺼져 있습니다. 실제 공개 여부는 별도 확인이 필요합니다.') : uiText('버킷의 퍼블릭 액세스 차단 옵션 4개 기준'));
        break;
      }
      case 'rds-instance': case 'rds-cluster': case 'ebs-volume': case 'efs': case 'ec2-instance': {
        const attachedEbs = node.type === 'ec2-instance';
        if (attachedEbs && !p['볼륨']) break;
        const encrypted = p[attachedEbs ? '연결 EBS 암호화' : '암호화'];
        add('데이터', encrypted == null ? 'unknown' : encrypted ? 'observed' : 'gap',
          (attachedEbs ? 'EBS · ' : '') + (encrypted == null ? uiText('암호화 미확인') : encrypted ? uiText('암호화 켜짐') : uiText('암호화 꺼짐')),
          attachedEbs ? String(p['미암호화 EBS'] || uiText('연결 EBS 암호화')) : uiText('저장 데이터 암호화 설정'));
        if (node.type === 'rds-instance' && p['퍼블릭 접근'] === true) {
          add('데이터', 'review', uiText('퍼블릭 접근 켜짐'), uiText('실제 접근 가능 여부는 네트워크 설정을 함께 확인하세요.'));
        }
        break;
      }
      case 'iam-role':
        add('IAM · KMS', p['신뢰 주체'] ? 'observed' : 'unknown', uiText('신뢰 주체'), String(p['신뢰 주체'] || '—'));
        break;
      case 'kms-key':
        add('IAM · KMS', !p['상태'] || p['상태'] === 'unknown' ? 'unknown' : p['상태'] === 'Enabled' ? 'observed' : 'review',
          String(p['상태'] || '—'), String(p['관리 주체'] ?? '—'));
        break;
    }
  }
  const rank = {gap:0,review:1,unknown:2,observed:3};
  return rows.sort((a,b) => rank[a.state] - rank[b.state] || a.node.name.localeCompare(b.node.name));
}
