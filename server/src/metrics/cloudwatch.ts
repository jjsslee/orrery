/**
 * CloudWatch metrics for the nodes of a graph.
 *
 * A static catalogue maps each node type to a handful of metrics (the first
 * one flagged `throughput` drives the node's traffic intensity). Queries are
 * batched into GetMetricData calls of ≤ 500 queries, grouped by region and
 * period, then folded back into MetricSeries per node. Traffic is the mean of
 * the last hour of the throughput metric, log-normalised per node type.
 */
import { CloudWatchClient, GetMetricDataCommand, type MetricDataQuery, type MetricDataResult } from '@aws-sdk/client-cloudwatch';
import pLimit from 'p-limit';
import { GRAPH_METRIC_WINDOW, queriesForNode, type MetricQuery, type MetricPoint, type MetricSeries, type MetricsBundle, type ResourceGraph } from '@orrery/shared';
import type { ClientFactory } from '../aws/clients.ts';

export { queriesForNode, lbDimension, type MetricSpec, type MetricQuery } from '@orrery/shared';

const DEFAULT_PERIOD = 300;
const BATCH = 500;
const CONCURRENCY = 6;

/** Mean of the points inside the last `windowMs`; falls back to the last 3 points. */
export function recentMean(points: MetricPoint[], now: number, windowMs = 60 * 60_000): number | undefined {
  const valid = points.filter((p) => Number.isFinite(p.v));
  if (!valid.length) return undefined;
  let recent = valid.filter((p) => p.t >= now - windowMs);
  if (!recent.length) recent = valid.slice(-3);
  return recent.reduce((s, p) => s + p.v, 0) / recent.length;
}

/** Per-type log normalisation: traffic = log1p(v) / log1p(max of that type). Zero/no data → omitted. */
export function normaliseTraffic(values: Array<{ nodeId: string; type: string; v: number }>): Record<string, number> {
  const maxByType = new Map<string, number>();
  for (const { type, v } of values) if (v > 0) maxByType.set(type, Math.max(maxByType.get(type) ?? 0, v));
  const out: Record<string, number> = {};
  for (const { nodeId, type, v } of values) {
    const max = maxByType.get(type);
    if (!max || !(v > 0)) continue;
    out[nodeId] = Math.round((Math.log1p(v) / Math.log1p(max)) * 1000) / 1000;
  }
  return out;
}

interface Batch { region?: string; period: number; window: number; queries: MetricQuery[] }

function groupBatches(queries: MetricQuery[]): Batch[] {
  const groups = new Map<string, Batch>();
  for (const q of queries) {
    const period = q.spec.period ?? DEFAULT_PERIOD;
    const window = q.spec.window ?? GRAPH_METRIC_WINDOW;
    const key = `${q.region ?? ''}|${period}|${window}`;
    const g = groups.get(key) ?? { region: q.region, period, window, queries: [] };
    g.queries.push(q);
    groups.set(key, g);
  }
  const out: Batch[] = [];
  for (const g of groups.values()) {
    for (let i = 0; i < g.queries.length; i += BATCH) out.push({ ...g, queries: g.queries.slice(i, i + BATCH) });
  }
  return out;
}

async function fetchBatch(clients: ClientFactory, batch: Batch, now: Date): Promise<Map<string, { points: MetricPoint[]; status?: string; awsStatus?: string; errorCode?: string; messages: string[] }>> {
  const cw = clients.get(CloudWatchClient, batch.region);
  // Ids must match /^[a-z][a-zA-Z0-9_]*$/; the index maps back to batch.queries[i]
  const MetricDataQueries: MetricDataQuery[] = batch.queries.map((q, i) => ({
    Id: `q${i}`,
    MetricStat: { Metric: { Namespace: q.spec.namespace, MetricName: q.spec.metric, Dimensions: q.dims }, Period: batch.period, Stat: q.spec.stat },
    ReturnData: true,
  }));
  const points = new Map<string, { points: MetricPoint[]; status?: string; awsStatus?: string; errorCode?: string; messages: string[] }>();
  let NextToken: string | undefined;
  do {
    let res;
    try {
      res = await cw.send(
      new GetMetricDataCommand({
        MetricDataQueries,
        StartTime: new Date(now.getTime() - batch.window * 1000),
        EndTime: now,
        ScanBy: 'TimestampAscending',
        NextToken,
      }),
    );
    } catch (err) {
      if (!points.size) throw err;
      const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      batch.queries.forEach((_query, i) => {
        const key = `q${i}`;
        const entry = points.get(key) ?? { points: [], status: 'InternalError', messages: [] };
        if (entry.status !== 'Forbidden' && entry.status !== 'InternalError') entry.status = 'PartialData';
        entry.errorCode = err instanceof Error ? err.name : 'UnknownError';
        entry.messages.push(message);
        points.set(key, entry);
      });
      return points;
    }
    for (const r of res.MetricDataResults ?? []) appendResult(points, r);
    NextToken = res.NextToken;
  } while (NextToken);
  return points;
}

function appendResult(points: Map<string, { points: MetricPoint[]; status?: string; awsStatus?: string; errorCode?: string; messages: string[] }>, r: MetricDataResult): void {
  if (!r.Id) return;
  const entry = points.get(r.Id) ?? { points: [], messages: [] };
  const list = entry.points;
  // A later complete page resolves PartialData; errors must never become success.
  if (entry.status !== 'InternalError' && entry.status !== 'Forbidden') entry.status = r.StatusCode;
  entry.awsStatus = entry.status;
  entry.messages.push(...(r.Messages ?? []).map((m) => `${m.Code ?? ''}: ${m.Value ?? ''}`));
  const ts = r.Timestamps ?? [];
  const vs = r.Values ?? [];
  for (let i = 0; i < ts.length; i++) {
    const v = vs[i];
    if (v == null || !Number.isFinite(v)) continue;
    list.push({ t: ts[i].getTime(), v });
  }
  points.set(r.Id, entry);
}

export async function collectMetrics(graph: ResourceGraph, clients: ClientFactory): Promise<MetricsBundle> {
  const now = new Date();
  const queries = graph.nodes.flatMap(queriesForNode);
  const batches = groupBatches(queries);
  const limit = pLimit(CONCURRENCY);

  const series: Record<string, MetricSeries[]> = {};
  const trafficInputs: Array<{ nodeId: string; type: string; v: number }> = [];

  await Promise.all(
    batches.map((batch) =>
      limit(async () => {
        let result: Map<string, { points: MetricPoint[]; status?: string; awsStatus?: string; errorCode?: string; messages: string[] }>;
        let batchError: string | undefined;
        let errorCode: string | undefined;
        try {
          result = await fetchBatch(clients, batch, now);
        } catch (err) {
          // One failed batch should not blank out every other metric.
          errorCode = err instanceof Error ? err.name : 'UnknownError';
          batchError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
          result = new Map();
        }
        batch.queries.forEach((q, i) => {
          const response = result.get(`q${i}`);
          const points = (response?.points ?? []).sort((a, b) => a.t - b.t);
          const status = batchError || response?.status === 'Forbidden' || response?.status === 'InternalError' || !response ? 'error' : response.status === 'PartialData' ? 'partial' : points.length ? 'complete' : 'empty';
          const list = series[q.nodeId] ?? (series[q.nodeId] = []);
          list.push({ name: q.spec.metric, label: q.spec.label, unit: q.spec.unit, stat: q.spec.stat, points, latest: points[points.length - 1]?.v ?? null, status, awsStatus: response?.awsStatus, errorCode: errorCode ?? response?.errorCode, messages: batchError ? [batchError] : response?.messages ?? ['CloudWatch 응답에서 지표가 누락되었습니다.'], period: batch.period, startTime: new Date(now.getTime() - batch.window * 1000).toISOString(), endTime: now.toISOString(), fetchedAt: now.toISOString(), lastDataAt: points.length ? new Date(points[points.length - 1].t).toISOString() : undefined, region: batch.region ?? graph.region });
          if (q.spec.throughput && status === 'complete') {
            const v = recentMean(points, now.getTime());
            if (v != null) trafficInputs.push({ nodeId: q.nodeId, type: q.type, v });
          }
        });
      }),
    ),
  );

  return { scope: { source: graph.source, account: graph.account, region: graph.region }, region: graph.region, collectedAt: now.toISOString(), series, traffic: normaliseTraffic(trafficInputs) };
}
