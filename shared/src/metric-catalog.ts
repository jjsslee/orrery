/** Shared by the preflight count, type view and CloudWatch collector. No AWS client dependency. */
import type { ResourceNode, ResourceType } from './index';

interface Dimension { Name: string; Value: string }

export interface MetricSpec {
  namespace: string;
  metric: string;
  stat: 'Sum' | 'Average' | 'Maximum' | 'Minimum' | 'SampleCount' | 'p95';
  label: string;
  unit: string;
  /** This metric drives the node's traffic intensity */
  throughput?: boolean;
  /** Seconds; default 300 */
  period?: number;
  /** Lookback window in seconds; default 3 h */
  window?: number;
}

export interface MetricQuery {
  nodeId: string;
  type: ResourceType;
  spec: MetricSpec;
  dims: Dimension[];
  /** Region override for global services (CloudFront → us-east-1) */
  region?: string;
}

export const GRAPH_METRIC_WINDOW = 3 * 3600;
const DAY = 86_400;

type Spec = Omit<MetricSpec, 'namespace'>;
const specs = (namespace: string, list: Spec[]): MetricSpec[] => list.map((s) => ({ namespace, ...s }));
const dim = (Name: string, Value: string): Dimension => ({ Name, Value });

const ALB = specs('AWS/ApplicationELB', [
  { metric: 'RequestCount', stat: 'Sum', label: '요청 수', unit: 'count', throughput: true },
  { metric: 'TargetResponseTime', stat: 'Average', label: '응답 시간', unit: 's' },
  { metric: 'HTTPCode_Target_5XX_Count', stat: 'Sum', label: '5xx 오류', unit: 'count' },
]);
const NLB = specs('AWS/NetworkELB', [
  { metric: 'ProcessedBytes', stat: 'Sum', label: '처리 바이트', unit: 'bytes', throughput: true },
  { metric: 'ActiveFlowCount', stat: 'Average', label: '활성 플로우', unit: 'count' },
  { metric: 'TCP_Target_Reset_Count', stat: 'Sum', label: '타깃 리셋', unit: 'count' },
]);
const EC2 = specs('AWS/EC2', [
  { metric: 'CPUUtilization', stat: 'Average', label: 'CPU 사용률', unit: '%' },
  { metric: 'NetworkOut', stat: 'Sum', label: '네트워크 송신', unit: 'bytes', throughput: true },
  { metric: 'NetworkIn', stat: 'Sum', label: '네트워크 수신', unit: 'bytes' },
]);
const RDS_INSTANCE = specs('AWS/RDS', [
  { metric: 'DatabaseConnections', stat: 'Average', label: '연결 수', unit: 'count', throughput: true },
  { metric: 'CPUUtilization', stat: 'Average', label: 'CPU 사용률', unit: '%' },
  { metric: 'FreeStorageSpace', stat: 'Average', label: '남은 스토리지', unit: 'bytes' },
]);
const RDS_CLUSTER = specs('AWS/RDS', [
  { metric: 'DatabaseConnections', stat: 'Average', label: '연결 수', unit: 'count', throughput: true },
  { metric: 'CPUUtilization', stat: 'Average', label: 'CPU 사용률', unit: '%' },
]);
const LAMBDA = specs('AWS/Lambda', [
  { metric: 'Invocations', stat: 'Sum', label: '호출 수', unit: 'count', throughput: true },
  { metric: 'Errors', stat: 'Sum', label: '오류', unit: 'count' },
  { metric: 'Duration', stat: 'Average', label: '실행 시간', unit: 'ms' },
]);
const NAT = specs('AWS/NATGateway', [
  { metric: 'BytesOutToDestination', stat: 'Sum', label: '송신 바이트', unit: 'bytes', throughput: true },
  { metric: 'ActiveConnectionCount', stat: 'Maximum', label: '활성 연결', unit: 'count' },
  { metric: 'ErrorPortAllocation', stat: 'Sum', label: '포트 할당 오류', unit: 'count' },
]);
const DYNAMODB = specs('AWS/DynamoDB', [
  { metric: 'ConsumedReadCapacityUnits', stat: 'Sum', label: '읽기 용량 소비', unit: 'count', throughput: true },
  { metric: 'ConsumedWriteCapacityUnits', stat: 'Sum', label: '쓰기 용량 소비', unit: 'count' },
  { metric: 'ThrottledRequests', stat: 'Sum', label: '스로틀링', unit: 'count' },
]);
const SQS = specs('AWS/SQS', [
  { metric: 'NumberOfMessagesSent', stat: 'Sum', label: '전송 메시지', unit: 'count', throughput: true },
  { metric: 'ApproximateNumberOfMessagesVisible', stat: 'Average', label: '대기 메시지', unit: 'count' },
  { metric: 'ApproximateAgeOfOldestMessage', stat: 'Maximum', label: '가장 오래된 메시지 나이', unit: 's' },
]);
const SNS = specs('AWS/SNS', [
  { metric: 'NumberOfMessagesPublished', stat: 'Sum', label: '게시 메시지', unit: 'count', throughput: true },
  { metric: 'NumberOfNotificationsFailed', stat: 'Sum', label: '전달 실패', unit: 'count' },
]);
const ELASTICACHE = specs('AWS/ElastiCache', [
  { metric: 'CurrConnections', stat: 'Average', label: '현재 연결', unit: 'count', throughput: true },
  { metric: 'CPUUtilization', stat: 'Average', label: 'CPU 사용률', unit: '%' },
  { metric: 'CacheHits', stat: 'Sum', label: '캐시 히트', unit: 'count' },
]);
const ECS = specs('AWS/ECS', [
  { metric: 'CPUUtilization', stat: 'Average', label: 'CPU 사용률', unit: '%', throughput: true },
  { metric: 'MemoryUtilization', stat: 'Average', label: '메모리 사용률', unit: '%' },
]);
const CLOUDFRONT = specs('AWS/CloudFront', [
  { metric: 'Requests', stat: 'Sum', label: '요청 수', unit: 'count', throughput: true },
  { metric: 'BytesDownloaded', stat: 'Sum', label: '다운로드 바이트', unit: 'bytes' },
  { metric: '5xxErrorRate', stat: 'Average', label: '5xx 비율', unit: '%' },
]);
const API_REST = specs('AWS/ApiGateway', [
  { metric: 'Count', stat: 'Sum', label: '요청 수', unit: 'count', throughput: true },
  { metric: '5XXError', stat: 'Sum', label: '5xx 오류', unit: 'count' },
  { metric: 'Latency', stat: 'Average', label: '지연', unit: 'ms' },
]);
const API_V2 = specs('AWS/ApiGateway', [
  { metric: 'Count', stat: 'Sum', label: '요청 수', unit: 'count', throughput: true },
  { metric: '5xx', stat: 'Sum', label: '5xx 오류', unit: 'count' },
  { metric: 'Latency', stat: 'Average', label: '지연', unit: 'ms' },
]);
const API_WEBSOCKET = specs('AWS/ApiGateway', [
  { metric: 'MessageCount', stat: 'Sum', label: '메시지 수', unit: 'count', throughput: true },
  { metric: 'IntegrationError', stat: 'Sum', label: '통합 오류', unit: 'count' },
  { metric: 'IntegrationLatency', stat: 'Average', label: '통합 지연', unit: 'ms' },
]);
const EFS = specs('AWS/EFS', [
  { metric: 'TotalIOBytes', stat: 'Sum', label: '총 I/O 바이트', unit: 'bytes', throughput: true },
  { metric: 'ClientConnections', stat: 'Sum', label: '클라이언트 연결', unit: 'count' },
]);
const EVENTS = specs('AWS/Events', [
  { metric: 'Invocations', stat: 'Sum', label: '호출 수', unit: 'count', throughput: true },
  { metric: 'FailedInvocations', stat: 'Sum', label: '호출 실패', unit: 'count' },
]);
const STATES = specs('AWS/States', [
  { metric: 'ExecutionsStarted', stat: 'Sum', label: '실행 시작', unit: 'count', throughput: true },
  { metric: 'ExecutionsFailed', stat: 'Sum', label: '실행 실패', unit: 'count' },
]);
const APPSYNC_GRAPHQL = specs('AWS/AppSync', [
  { metric: 'Requests', stat: 'Sum', label: '요청 수', unit: 'count', throughput: true },
  { metric: 'Latency', stat: 'Average', label: '지연', unit: 'ms' },
  { metric: '5XXError', stat: 'Sum', label: '5xx 오류', unit: 'count' },
]);
const APPSYNC_EVENTS = specs('AWS/AppSync', [
  { metric: 'Requests', stat: 'Sum', label: '요청 수', unit: 'count', throughput: true },
  { metric: 'ActiveConnections', stat: 'Average', label: '활성 연결', unit: 'count' },
  { metric: 'SuccessfulEvents', stat: 'Sum', label: '성공 이벤트', unit: 'count' },
  { metric: '5XXError', stat: 'Sum', label: '5xx 오류', unit: 'count' },
]);
const ASG = specs('AWS/AutoScaling', [{ metric: 'GroupInServiceInstances', stat: 'Average', label: '서비스 중 인스턴스', unit: 'count' }]);
const S3_SIZE: MetricSpec = { namespace: 'AWS/S3', metric: 'BucketSizeBytes', stat: 'Average', label: '저장 용량', unit: 'bytes', period: DAY, window: 3 * DAY };
const S3_OBJECTS: MetricSpec = { namespace: 'AWS/S3', metric: 'NumberOfObjects', stat: 'Average', label: '객체 수', unit: 'count', period: DAY, window: 3 * DAY };

/** arn:...:loadbalancer/app/name/id → app/name/id (CloudWatch LoadBalancer dimension) */
export function lbDimension(nativeId: string): string | undefined {
  const i = nativeId.indexOf('loadbalancer/');
  return i >= 0 ? nativeId.slice(i + 'loadbalancer/'.length) : undefined;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Catalogue lookup: which metrics to fetch for one node. Pure, so it is unit-testable. */
export function queriesForNode(node: ResourceNode): MetricQuery[] {
  const q = (spec: MetricSpec[], dims: Dimension[], region?: string): MetricQuery[] =>
    spec.map((s) => ({ nodeId: node.id, type: node.type, spec: s, dims, region }));
  const id = node.nativeId;
  switch (node.type) {
    case 'load-balancer': {
      const lb = lbDimension(id);
      if (!lb) return [];
      const kind = str(node.props['_lbType']) ?? 'application';
      if (kind === 'application') return q(ALB, [dim('LoadBalancer', lb)]);
      if (kind === 'network') return q(NLB, [dim('LoadBalancer', lb)]);
      return [];
    }
    case 'target-group': {
      const arn = str(node.props._metricLoadBalancerArn);
      const lb = arn ? lbDimension(arn) : undefined;
      const tg = id.match(/:targetgroup\/(.+)$/)?.[1];
      if (!lb?.startsWith('app/') || !tg) return [];
      return q(specs('AWS/ApplicationELB', [
        {metric:'HealthyHostCount',stat:'Minimum',label:'정상 대상 최솟값',unit:'count'},
        {metric:'UnHealthyHostCount',stat:'Maximum',label:'비정상 대상 최댓값',unit:'count'},
        {metric:'HTTPCode_Target_5XX_Count',stat:'Sum',label:'대상 5xx 오류',unit:'count'},
        {metric:'TargetResponseTime',stat:'p95',label:'대상 응답 시간 p95',unit:'s'},
      ]), [dim('LoadBalancer',lb),dim('TargetGroup',`targetgroup/${tg}`)]);
    }
    case 'ec2-instance': return q(EC2, [dim('InstanceId', id)]);
    case 'rds-instance': return q(RDS_INSTANCE, [dim('DBInstanceIdentifier', id)]);
    case 'rds-cluster': return q(RDS_CLUSTER, [dim('DBClusterIdentifier', id)]);
    case 'lambda': return q(LAMBDA, [dim('FunctionName', id)]);
    case 'nat-gateway': return q(NAT, [dim('NatGatewayId', id)]);
    case 'dynamodb-table': return q(DYNAMODB, [dim('TableName', id)]);
    case 'sqs-queue': return q(SQS, [dim('QueueName', id)]);
    case 'sns-topic': return q(SNS, [dim('TopicName', id)]);
    case 'elasticache': {
      const cluster = str(node.props['_cacheClusterId']) ?? id;
      return q(ELASTICACHE, [dim('CacheClusterId', cluster)]);
    }
    case 'ecs-service': {
      const i = id.indexOf('/');
      if (i < 0) return [];
      return q(ECS, [dim('ClusterName', id.slice(0, i)), dim('ServiceName', id.slice(i + 1))]);
    }
    case 'ecs-cluster': return q(ECS, [dim('ClusterName', id)]);
    case 'cloudfront': return q(CLOUDFRONT, [dim('Region', 'Global'), dim('DistributionId', id)], 'us-east-1');
    case 'api-gateway': {
      const kind = str(node.props['_apiKind']) ?? 'rest';
      return kind === 'rest' ? q(API_REST, [dim('ApiName', node.name)]) : q(kind === 'websocket' ? API_WEBSOCKET : API_V2, [dim('ApiId', id)]);
    }
    case 'appsync-api':
      return str(node.props['_apiKind']) === 'events' ? q(APPSYNC_EVENTS, [dim('EventAPIId', id)]) : q(APPSYNC_GRAPHQL, [dim('GraphQLAPIId', id)]);
    case 'efs': return q(EFS, [dim('FileSystemId', id)]);
    case 'eventbridge-rule': return q(EVENTS, [dim('RuleName', str(node.props['_ruleName']) ?? id)]);
    case 'step-function': return node.arn ? q(STATES, [dim('StateMachineArn', node.arn)]) : [];
    case 'autoscaling-group': return q(ASG, [dim('AutoScalingGroupName', id)]);
    case 's3-bucket':
      return [
        ...q([S3_SIZE], [dim('BucketName', id), dim('StorageType', 'StandardStorage')]),
        ...q([S3_OBJECTS], [dim('BucketName', id), dim('StorageType', 'AllStorageTypes')]),
      ];
    default: return [];
  }
}
