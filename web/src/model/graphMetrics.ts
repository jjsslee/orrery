import { queriesForNode, type MetricSeries, type MetricsBundle, type ResourceGraph } from '@orrery/shared';

export function metricCounts(graph: ResourceGraph) {
  let resources = 0, queries = 0;
  for (const node of graph.nodes) {
    const count = queriesForNode(node).length;
    if (count) resources++;
    queries += count;
  }
  return { resources, queries };
}

export function metricResult(bundle: MetricsBundle) {
  let failed = 0, total = 0, firstProblem: MetricSeries | undefined;
  for (const list of Object.values(bundle.series)) {
    for (const series of list) {
      total++;
      if (series.status === 'error') failed++;
      if (series.status === 'error' || series.status === 'partial') firstProblem ??= series;
    }
  }
  const outcome = failed === total ? 'error' : firstProblem ? 'partial' : 'complete';
  const reason = firstProblem?.messages?.[0] || firstProblem?.errorCode || firstProblem?.awsStatus;
  return { outcome, reason };
}
