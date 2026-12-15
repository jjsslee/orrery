import type { ResourceEdge, ResourceGraph, ResourceNode } from '@orrery/shared';

export const ZONE_LABEL = {
  internal: '내부망', external: '외부망', mixed: '혼합', unknown: '미확인', na: '해당 없음',
};
export const ACCESS_LABEL = {
  direct: '직접 접근', indirect: '간접 접근', both: '직접·간접', private: '내부 전용', unknown: '미확인', na: '해당 없음',
};
type Zone = keyof typeof ZONE_LABEL;
type Access = keyof typeof ACCESS_LABEL;
export interface NetworkFilter { zone?: Zone; access?: Access }
export interface NetworkInfo {
  zone: Zone;
  zoneReason: string;
  access: Access;
  accessReason: string;
  /** One example of a configured path, including the destination. */
  path?: string[];
}

export function matchesNetwork(info: NetworkInfo, {zone, access}: NetworkFilter) {
  if (zone && zone !== info.zone) return false;
  return !access || access === info.access || (info.access === 'both' && (access === 'direct' || access === 'indirect'));
}

const noZone = '망 구분을 적용하지 않는 자원입니다.';
const noAccess = '외부 접근 경로 분류 대상이 아닙니다.';
const unknownZone = '모든 관련 서브넷의 라우팅을 확인할 수 없습니다.';
const unknownAccess = '수집한 설정만으로 외부 접근 경로를 확인할 수 없습니다.';
const endpointZone = '서비스의 엔드포인트 설정 기준입니다.';

function zones(values: Zone[]): Zone {
  if (!values.length || values.includes('unknown')) return 'unknown';
  return new Set(values).size > 1 ? 'mixed' : values[0];
}

function endpoint(node: ResourceNode): NetworkInfo | undefined {
  const p = node.props;
  function entry(zone: Zone, access: Access, reason: string): NetworkInfo {
    return {zone, access, zoneReason: endpointZone, accessReason: reason};
  }
  switch (node.type) {
    case 'load-balancer':
      if (p['스킴'] === 'internal') return entry('internal', 'private', '내부용 로드 밸런서입니다.');
      if (p['스킴'] === 'internet-facing') {
        return p['리스너'] && p['리스너'] !== '0개'
          ? entry('external', 'direct', '인터넷용 로드 밸런서에 리스너가 있습니다.')
          : entry('external', 'unknown', '인터넷용 로드 밸런서의 리스너를 확인할 수 없습니다.');
      }
      break;
    case 'cloudfront':
      if (p['활성화'] === true) return entry('external', 'direct', '활성화된 CloudFront 배포입니다.');
      if (p['활성화'] === false) return entry('external', 'unknown', '비활성 배포는 외부 진입점에서 제외합니다.');
      break;
    case 'api-gateway': {
      const type = p['엔드포인트 유형'];
      if (type === 'PRIVATE') return entry('internal', 'private', '비공개 REST API 엔드포인트입니다.');
      if (type === 'REGIONAL' || type === 'EDGE' || p['유형'] === 'HTTP' || p['유형'] === 'WEBSOCKET') {
        return p['기본 엔드포인트 사용'] === true && (p['스테이지'] || node.wafStages?.length)
          ? entry('external', 'direct', '공개 기본 엔드포인트와 배포 스테이지가 있습니다.')
          : entry('external', 'unknown', '활성 기본 엔드포인트와 배포 스테이지를 모두 확인해야 합니다.');
      }
      break;
    }
    case 'appsync-api':
      if (p['가시성'] === 'GLOBAL') return entry('external', 'direct', 'AppSync API의 가시성이 GLOBAL입니다.');
      if (p['가시성'] === 'PRIVATE') return entry('internal', 'private', 'AppSync API의 가시성이 PRIVATE입니다.');
      break;
    default: return undefined;
  }
  return entry('unknown', 'unknown', unknownAccess);
}

// Only follow actual delivery settings. A DNS record, SG permission, VPC route,
// service reference or unverified target-group association is not a forwarding rule.
function forwards(from: ResourceNode, to: ResourceNode, edge: ResourceEdge) {
  if (from.type === 'cloudfront') return edge.kind === 'origin';
  if (from.type === 'api-gateway') return edge.kind === 'invokes' && to.type === 'lambda';
  if (edge.kind !== 'targets') return false;
  if (from.type === 'load-balancer') {
    return to.type === 'target-group' && edge.props?.['근거'] === 'listener rule' && edge.props.weight !== 0;
  }
  return from.type === 'target-group' && edge.props?.['상태'] !== 'unused';
}

// The graph is replaced on recollection or live refresh. Keep classification
// independent of the visible subgraph, current language and target group folding.
const indexes = new WeakMap<ResourceGraph, ReadonlyMap<string, NetworkInfo>>();
export function networkIndex(graph: ResourceGraph): ReadonlyMap<string, NetworkInfo> {
  const cached = indexes.get(graph);
  if (cached) return cached;
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const subnets = new Map(graph.nodes.filter(n => n.type === 'subnet').map(n => [n.nativeId, n]));
  const routes = new Map<string, NonNullable<ResourceNode['internetRoutes']>>();
  const links = new Map<string, ResourceNode[]>();
  const next = new Map<string, ResourceNode[]>();
  const append = (map: Map<string, ResourceNode[]>, key: string, node: ResourceNode) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(node);
  };
  for (const subnet of subnets.values()) {
    if (subnet.parentId) append(links, subnet.parentId, subnet);
    if (subnet.internetRoutes) routes.set(subnet.id, subnet.internetRoutes);
  }
  for (const edge of graph.edges) {
    if (edge.observation && edge.observation.state !== 'current') continue;
    const from = byId.get(edge.source), to = byId.get(edge.target);
    if (!from || !to) continue;
    // Older snapshots counted only default routes in the subnet flag but kept exact destinations.
    if (from.type === 'subnet' && !from.internetRoutes && to.type === 'internet-gateway' &&
        edge.kind === 'routes' && edge.props?.['상태'] === 'active' && edge.label?.includes('/')) {
      const families = routes.get(from.id) ?? { ipv4: false, ipv6: false };
      families[edge.label.includes(':') ? 'ipv6' : 'ipv4'] = true;
      routes.set(from.id, families);
    }
    if (forwards(from, to, edge)) append(next, from.id, to);
    if ((from.type === 'ecs-service' && edge.kind === 'attached' && edge.props?.role === 'execution-host') ||
        (from.type === 'rds-cluster' && edge.kind === 'member' && to.type === 'rds-instance') ||
        (from.type === 'efs' && edge.kind === 'mounts') ||
        (from.type === 'vpc-endpoint' && edge.kind === 'attached' && to.type === 'subnet')) append(links, from.id, to);
  }

  function subnetZone(n?: ResourceNode): Zone {
    const route = n && routes.get(n.id);
    if (route) return route.ipv4 || route.ipv6 ? 'external' : 'internal';
    const flag = n?.props['퍼블릭'];
    return flag === true ? 'external' : flag === false ? 'internal' : 'unknown';
  }
  function configuredSubnets(n: ResourceNode) {
    const ids = n.props['설정 서브넷'];
    return typeof ids === 'string' && ids ? ids.split(',').map(id => subnets.get(id.trim())) : [];
  }
  function placement(n: ResourceNode): Zone {
    if (n.type === 'subnet') return subnetZone(n);
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    if (parent?.type === 'subnet') return subnetZone(parent);
    const configured = configuredSubnets(n);
    if (configured.length) return zones(configured.map(subnetZone));
    const related = links.get(n.id) ?? [];
    switch (n.type) {
      case 'vpc': return zones(related.map(subnetZone));
      case 'efs': case 'vpc-endpoint':
        return related.length === n.props[n.type === 'efs' ? '마운트 타깃' : '서브넷'] ? zones(related.map(subnetZone)) : 'unknown';
      case 'ecs-service':
        return n.parentId && n.props['배치 근거'] === '실행 태스크의 EC2 호스트' && related.length === n.props._hostCount
          ? zones(related.map(host => subnetZone(byId.get(host.parentId ?? '')))) : 'unknown';
      case 'rds-cluster':
        return related.length === n.props['멤버 수'] ? zones(related.map(placement)) : 'unknown';
      case 'lambda': return n.props['배치 근거'] === '사용자 VPC 연결 없음' ? 'na' : 'unknown';
      case 'rds-instance': case 'ec2-instance': case 'autoscaling-group': case 'elasticache':
      case 'eks-cluster': case 'nat-gateway': case 'ip-target': case 'configuration-target':
        return 'unknown';
      default: return 'na';
    }
  }

  function classify(n: ResourceNode): NetworkInfo {
    const front = endpoint(n);
    if (front) return front;
    const zone = placement(n);
    const zoneReason = zone === 'unknown' ? unknownZone : zone === 'na' ? noZone :
      zone === 'mixed' ? '인터넷 게이트웨이 경로가 있는 서브넷과 없는 서브넷이 섞여 있습니다.' :
      zone === 'external' ? '관련 서브넷에 인터넷 게이트웨이로 향하는 활성 경로가 있습니다.' :
      '관련 서브넷에 인터넷 게이트웨이로 향하는 활성 경로가 없습니다.';
    function result(access: Access, accessReason: string): NetworkInfo {
      return { zone, zoneReason, access, accessReason };
    }
    const p = n.props;
    switch (n.type) {
      case 'ec2-instance': {
        const subnet = byId.get(n.parentId ?? '');
        const route = subnet && routes.get(subnet.id);
        if (route?.ipv4 && p['퍼블릭 IP']) return result('direct', '퍼블릭 IPv4 주소와 인터넷 게이트웨이의 IPv4 경로가 있습니다.');
        if (route?.ipv6 && p._ipv6 && subnet?.props._publicIpv6 === true) return result('direct', 'IPv6 주소와 인터넷 게이트웨이의 IPv6 경로가 있습니다.');
        return result('unknown', unknownAccess);
      }
      case 'rds-instance': case 'rds-cluster':
        if (p['퍼블릭 접근'] === true) return result('direct', 'RDS 퍼블릭 접근이 켜져 있습니다.');
        if (p['퍼블릭 접근'] === false) return result('private', 'RDS 퍼블릭 접근이 꺼져 있습니다.');
        return result('unknown', unknownAccess);
      case 'eks-cluster':
        if (p['퍼블릭 엔드포인트'] === true) return result('direct', 'EKS 퍼블릭 API 엔드포인트가 켜져 있습니다.');
        if (p['퍼블릭 엔드포인트'] === false) return result('private', 'EKS 퍼블릭 API 엔드포인트가 꺼져 있습니다.');
        return result('unknown', unknownAccess);
      case 'ecs-service':
        if (p._assignPublicIp && zone === 'external' && configuredSubnets(n).every(s => s && routes.get(s.id)?.ipv4)) {
          return result('direct', 'ECS 서비스에 퍼블릭 IP 할당이 켜져 있고 설정 서브넷에 IPv4 인터넷 경로가 있습니다.');
        }
        return result('unknown', unknownAccess);
      case 'lambda': case 'ip-target': case 'target-group': case 'configuration-target':
      case 's3-bucket': case 'opensearch-collection': case 'efs': case 'elasticache': case 'vpc-endpoint':
        return result('unknown', unknownAccess);
      default: return result('na', noAccess);
    }
  }

  const index = new Map(graph.nodes.map(n => [n.id, classify(n)]));
  // Multi-source breadth-first search picks one shortest example per resource.
  const queue = graph.nodes.filter(n => index.get(n.id)?.access === 'direct' && next.has(n.id));
  const seen = new Set(queue.map(n => n.id));
  for (const source of queue) {
    const current = index.get(source.id)!;
    const path = current.access === 'both' ? [source.name] : current.path ?? [source.name];
    for (const target of next.get(source.id) ?? []) {
      const info = index.get(target.id)!;
      if (info.path) continue;
      info.path = [...path, target.name];
      info.access = info.access === 'direct' ? 'both' : 'indirect';
      if (!seen.has(target.id)) { seen.add(target.id); queue.push(target); }
    }
  }
  indexes.set(graph, index);
  return index;
}
