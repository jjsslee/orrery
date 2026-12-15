import type { MonitoringScope, PipelinePage, PipelineHistory, PipelineDetail } from '@orrery/shared';
import type { SsoLoginStatus, CleanupHistory, CollectEvent, MetricsBundle, ProfileInfo, ResourceGraph, StatusBundle, MonitoringAlarmSnapshot, MonitoringResourceIndex, MonitoringResourceType, AlarmHistorySnapshot, MonitoringMetricsSnapshot, MonitoringRelatedSnapshot, MonitoringResourceResolution } from '@orrery/shared';
import { authHeaders } from './auth';
import { streamGraph } from './stream';

const q = (params: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1]))).toString();

async function json<T>(url: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  const res = await fetch(url, { signal, headers: { ...authHeaders(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* ignore */ }
    throw Object.assign(new Error(message), { status: res.status });
  }
  return (await res.json()) as T;
}

export const api = {
  pipelines: (profile: string, region: string, nextToken?: string, signal?: AbortSignal) => json<PipelinePage & { scope: MonitoringScope }>(`/api/pipelines?${q({ profile, region, nextToken })}`, signal),
  pipelineHistory: (profile: string, region: string, name: string, nextToken?: string, signal?: AbortSignal) => json<PipelineHistory & { scope: MonitoringScope }>(`/api/pipelines?${q({ profile, region, name, nextToken })}`, signal),
  pipelineDetail: (profile: string, region: string, name: string, execution: string, signal?: AbortSignal) => json<PipelineDetail & { scope: MonitoringScope }>(`/api/pipelines?${q({ profile, region, name, execution })}`, signal),
  setLanguage: (language: 'en' | 'ko') => json<{ language: 'en' | 'ko' }>('/api/preferences/language', undefined, { language }),
  ssoLogin: (profile: string) => json<SsoLoginStatus>('/api/sso/login', undefined, { profile }),
  ssoLoginStatus: (id: string) => json<SsoLoginStatus>(`/api/sso/login/${encodeURIComponent(id)}`),
  ssoLoginCancel: (id: string) => json<SsoLoginStatus>(`/api/sso/login/${encodeURIComponent(id)}/cancel`, undefined, {}),
  cleanupHistory: (profile: string, region: string, findingId: string, collectedAt: string, signal?: AbortSignal) => json<CleanupHistory>(`/api/cleanup/history?${q({ profile, region })}`, signal, { findingId, collectedAt }),
  profiles: () => json<{ profiles: ProfileInfo[]; defaultProfile: string; env: boolean }>('/api/profiles'),
  regions: (profile: string, signal?: AbortSignal) => json<{ regions: string[] }>(`/api/regions?${q({ profile })}`, signal),
  identity: (profile: string, region: string, signal?: AbortSignal, reconnect = false) => json<{ account: string; arn: string; region: string; source: string }>(`/api/identity?${q({ profile, region, reconnect: reconnect ? '1' : undefined })}`, signal),
  graph: (profile: string, region: string, refresh?: boolean) => json<ResourceGraph>(`/api/graph?${q({ profile, region, refresh: refresh ? '1' : undefined })}`),
  metrics: (profile: string, region: string, refresh?: boolean, signal?: AbortSignal, collectedAt?: string) => json<MetricsBundle>(`/api/metrics?${q({ profile, region, collectedAt, refresh: refresh ? '1' : undefined })}`, signal),
  collectors: () => json<Record<string, string>>('/api/collectors'),
  status: (profile: string, region: string, signal?: AbortSignal) => json<StatusBundle>(`/api/status?${q({ profile, region })}`, signal),

  monitoringAlarms: (profile: string, region: string, refresh = false, signal?: AbortSignal) => json<MonitoringAlarmSnapshot>(`/api/monitoring/alarms?${q({ profile, region, refresh: refresh ? '1' : undefined })}`, signal),
  monitoringResources: (profile: string, region: string, type: MonitoringResourceType, signal?: AbortSignal, refresh = false) => json<MonitoringResourceIndex>(`/api/monitoring/resources?${q({ profile, region, type, refresh: refresh ? '1' : undefined })}`, signal),
  monitoringRelated: (profile: string, region: string, resourceKey: string, signal?: AbortSignal, refresh = false, depth = 1, group = 'execution', offset = 0, revision?: string) => json<MonitoringRelatedSnapshot>(`/api/monitoring/related?${q({ profile, region, resourceKey, depth: String(depth), group, offset: String(offset), revision, connections: '1', refresh: refresh ? '1' : undefined })}`, signal),
  monitoringResolve: (profile: string, region: string, resourceKeys: string[], signal?: AbortSignal) => json<MonitoringResourceResolution>(`/api/monitoring/resources/resolve?${q({ profile, region })}`, signal, { resourceKeys }),
  monitoringMetrics: (profile: string, region: string, resourceKeys: string[], range: { startTime: string; endTime: string }, refresh = false, signal?: AbortSignal, contexts?: Record<string,string>) => json<MonitoringMetricsSnapshot>(`/api/monitoring/metrics?${q({ profile, region })}`, signal, { resourceKeys, range, refresh, contexts }),
  monitoringHistory: (profile: string, region: string, name: string, type: 'metric' | 'composite', window: { start: string; end: string }, nextToken?: string, signal?: AbortSignal) => json<AlarmHistorySnapshot>(`/api/monitoring/alarms/history?${q({ profile, region, name, type, ...window, nextToken })}`, signal),

  /** Streams collection progress; resolves with the graph. */
  streamGraph(profile: string, region: string, refresh: boolean, onEvent: (e: CollectEvent) => void, signal?: AbortSignal): Promise<ResourceGraph> {
    return streamGraph(`/api/graph/stream?${q({ profile, region, refresh: refresh ? '1' : undefined })}`, onEvent, signal);
  },
};
