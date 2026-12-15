import {currentCleanup, type CollectorReport, type ResourceGraph, type ResourceNode, type StatusBundle} from '@orrery/shared';
import type {CollectorOutput} from '../collectors/types.ts';
import {assembleGraph, applyAlarms} from './assemble.ts';
const STATUS_PROPS = ['상태', '상태 검사', '마지막 상태 검사', '상태 검사 확인 시각', '희망/실행 작업', '실행 작업', '정상/전체', '현재 인스턴스', '배포 상태'];
export const STATUS_COLLECTORS = ['ec2', 'elb', 'rds', 'ecs', 'network', 'elasticache'];

function statusProps(node: ResourceNode) {
  const props: ResourceNode['props'] = {};
  for (const key of STATUS_PROPS) if (key in node.props) props[key] = node.props[key];
  return props;
}

function statusObservation(reports: CollectorReport[], attemptedAt: string, previous?: string) {
  const failures = reports.filter(r => r.collector !== 'alarms' && !r.ok);
  return {
    attemptedAt,
    succeededAt: failures.length ? previous : attemptedAt,
    error: failures.length ? failures.map(r => `${r.collector}: ${r.error ?? '조회 실패'}`).join('; ') : undefined,
  };
}

/** A full pass already read status and alarms. Preserve any partial failures without repeating the pass. */
export function statusFromCollection(graph: ResourceGraph): StatusBundle {
  const reports = graph.reports.filter(r => STATUS_COLLECTORS.includes(r.collector) || r.collector === 'alarms');
  const bundle: StatusBundle = {
    scope: { source: graph.source, account: graph.account, region: graph.region },
    collectedAt: graph.collectedAt, checked: graph.nodes.length, nodes: {}, edges: {}, durationMs: 0, reports,
    statusObservation: statusObservation(reports, graph.collectedAt), alarmObservation: graph.alarmObservation,
  };
  for (const n of graph.nodes) bundle.nodes[n.id] = {
    status: n.status, statusLabel: n.statusLabel, alarms: n.alarms ?? [], props: { ...statusProps(n), 경보: n.props['경보'] ?? 0 },
  };
  for (const e of graph.edges) if (e.status) bundle.edges[e.id] = e.status;
  return bundle;
}

function keepLastCheck(node: ResourceNode, old: ResourceNode, previous: ResourceGraph): void {
  if (node.type !== 'ec2-instance' || node.props['상태'] !== 'running' || node.props['상태 검사'] != null) return;
  const check = old.props['상태 검사'] ?? old.props['마지막 상태 검사'];
  if (!check || old.props['상태'] !== 'running') return;
  node.props['마지막 상태 검사'] = check;
  node.props['상태 검사 확인 시각'] = old.props['상태 검사 확인 시각'] ?? previous.statusObservation?.succeededAt ?? previous.collectedAt;
}

export function preserveEc2Checks(graph: ResourceGraph, previous?: ResourceGraph): void {
  if (!previous || graph.account !== previous.account || graph.source !== previous.source || graph.region !== previous.region) return;
  const oldById = new Map(previous.nodes.filter(n => n.type === 'ec2-instance').map(n => [n.id, n]));
  for (const node of graph.nodes) {
    const old = oldById.get(node.id);
    if (old) keepLastCheck(node, old, previous);
  }
}

export function mergeStatus(graph: ResourceGraph, outputs: CollectorOutput[], reports: CollectorReport[]): StatusBundle {
  const fresh = assembleGraph(outputs.map((out) => ({ ...out, alarms: [] })), reports, { account: graph.account, region: graph.region, source: graph.source });
  const bundle: StatusBundle = { scope: { source: graph.source, account: graph.account, region: graph.region }, collectedAt: fresh.collectedAt, checked: 0, nodes: {}, edges: {}, durationMs: 0, reports };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const n of fresh.nodes) {
    const old = byId.get(n.id);
    if (!old) continue;
    bundle.checked++;
    keepLastCheck(n, old, graph);
    const props = statusProps(n);
    bundle.nodes[n.id] = { status: n.status, statusLabel: n.statusLabel, alarms: n.alarms, props };
    old.baseStatus = n.baseStatus ?? n.status;
    old.baseStatusLabel = n.baseStatusLabel;
    Object.assign(old.props, props);
  }
  const attemptedAt = bundle.collectedAt;
  const alarmReport = reports.find((r) => r.collector === 'alarms');
  if (alarmReport?.ok) {
    applyAlarms(byId, outputs.flatMap((out) => out.alarms ?? []), graph.account);
    graph.alarmObservation = { attemptedAt, succeededAt: attemptedAt };
  } else {
    // Recompute only runtime status while preserving the last successful alarm snapshot.
    for (const n of graph.nodes) {
      if (n.alarms?.length) { n.status = 'critical'; n.statusLabel = `알람 ${n.alarms.length}건`; }
      else { n.status = n.baseStatus ?? n.status; n.statusLabel = n.baseStatusLabel ?? n.statusLabel; }
    }
    graph.alarmObservation = { attemptedAt, succeededAt: graph.alarmObservation?.succeededAt, error: alarmReport?.error ?? '경보 조회 결과 없음' };
  }
  graph.statusObservation = statusObservation(reports, attemptedAt, graph.statusObservation?.succeededAt);
  bundle.statusObservation = graph.statusObservation;
  bundle.alarmObservation = graph.alarmObservation;
  if (graph.cleanup) {
    graph.cleanup = currentCleanup(graph.cleanup, byId);
    if (graph.cleanup.stoppedEc2Changed) bundle.cleanup = graph.cleanup;
  }
  for (const n of graph.nodes) {
    bundle.nodes[n.id] = { status: n.status, statusLabel: n.statusLabel, alarms: n.alarms ?? [], props: { ...(bundle.nodes[n.id]?.props ?? {}), 경보: n.props['경보'] ?? 0 } };
  }
  const oldEdges = new Map(graph.edges.map((e) => [e.id, e]));
  for (const e of fresh.edges) {
    const old = oldEdges.get(e.id);
    if (!old || !e.status) continue;
    bundle.edges[e.id] = e.status;
    old.status = e.status;
  }
  return bundle;
}

/** A failed full topology collection must not turn last-known ALARM into recovery. */
export function preserveAlarmSnapshot(graph: ResourceGraph, previous?: ResourceGraph): void {
  if (!previous || graph.account !== previous.account || graph.source !== previous.source || graph.region !== previous.region) return;
  const oldById = new Map(previous.nodes.map((n) => [n.id, n]));
  for (const node of graph.nodes) {
    const old = oldById.get(node.id);
    if (!old) continue;
    node.alarms = old.alarms ? [...old.alarms] : undefined;
    if (old.props['경보'] !== undefined) node.props['경보'] = old.props['경보'];
    if (node.alarms?.length) { node.status = 'critical'; node.statusLabel = `알람 ${node.alarms.length}건`; }
  }
  if (graph.alarmObservation) graph.alarmObservation.succeededAt = previous.alarmObservation?.succeededAt;
}
