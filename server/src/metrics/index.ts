/**
 * CloudWatch metrics for nodes in a graph. Collected in ./cloudwatch.ts;
 * this façade keeps the HTTP layer independent of the metric catalogue.
 */
import type { MetricsBundle, ResourceGraph } from '@orrery/shared';
import type { ClientFactory } from '../aws/clients.ts';
import { collectMetrics } from './cloudwatch.ts';

export async function metricsForGraph(graph: ResourceGraph | undefined, clients: ClientFactory, revision?: string): Promise<MetricsBundle> {
  // A metered request must never silently expand beyond the graph previewed by the user.
  if (!graph || (revision && graph.collectedAt !== revision)) {
    throw Object.assign(new Error('구성이 변경되었습니다. 다시 수집한 뒤 지표를 조회하세요.'), { statusCode: 409 });
  }
  return collectMetrics(graph, clients);
}
