import { locale, uiText, useLanguage } from '../i18n';
import { useMemo, useState } from 'react';
import type { MetricSeries, ResourceNode, ResourceType, Status } from '@orrery/shared';
import { CATEGORY_LABEL, STATUS_LABEL, GRAPH_METRIC_WINDOW, queriesForNode } from '@orrery/shared';
import { useStore } from '../model/store';
import { CATEGORY_ORDER, STATUS_ORDER, TYPES_BY_CATEGORY, TYPE_META } from '../model/types';
import { TypeIcon } from '../components/TypeIcon';
import { StatusDot } from '../components/StatusDot';
import { fmtNumber, fmtProp, fmtRelative } from '../components/format';
import { ChevronDown, LocateFixed } from 'lucide-react';
import { matchesResource } from '../model/resourceSearch';
import { matchesNetwork, networkIndex } from '../model/network';
import { NetworkBadges } from '../components/NetworkBadges';

const PAGE = 24;

function MiniTrend({ points, color }: { points: number[]; color: string }) {
  if (points.length < 2) return <span className="trend-empty">–</span>;
  const w = 72, h = 18, max = Math.max(...points, 1e-9);
  const d = points.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i / (points.length - 1)) * w},${h - (v / max) * (h - 2) - 1}`).join(' ');
  return <svg className="trend" width={w} height={h} aria-hidden><path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" /></svg>;
}

function PrimaryMetric({ node, series, failed }: { node: ResourceNode; series?: MetricSeries[]; failed: boolean }) {
  const spec = queriesForNode(node)[0]?.spec;
  if (!spec) return <span className="muted">{uiText('미지원')}</span>;
  // Batch completion order is independent of catalogue order.
  const value = series?.find(s => s.name === spec.metric);
  const duration = value?.startTime && value.endTime ? (Date.parse(value.endTime) - Date.parse(value.startTime)) / 1000 : 0;
  const seconds = duration || spec.window || GRAPH_METRIC_WINDOW;
  const period = seconds % 86400 === 0 ? uiText`${seconds / 86400}일` : uiText`${seconds / 3600}시간`;
  const state = !value ? (failed || series ? uiText('조회 오류') : uiText('미조회'))
    : value.status === 'error' ? uiText('조회 오류') : value.status === 'partial' ? uiText('부분 결과')
    : value.status === 'empty' || value.latest == null ? uiText('데이터 없음') : '';
  return <>
    <div className="tv-metric-label">{uiText(value?.label ?? spec.label)} · {period}</div>
    <div className="tv-metric-value">
      {value && value.latest != null && value.status !== 'error' && <>
        {!state && <MiniTrend points={value.points.map(p => p.v)} color={`var(--cat-${node.category})`} />}
        <span className="tnum tv-latest">{fmtNumber(value.latest, value.unit)}</span>
      </>}
      {state && <span title={value?.messages?.[0] || value?.errorCode || value?.awsStatus}>{state}</span>}
    </div>
  </>;
}

export function TypeView() {
  useLanguage();
  const graph = useStore((s) => s.graph);
  const failed = useStore(s => !!s.metricsError);
  const metrics = useStore((s) => s.metrics);
  const query = useStore((s) => s.query);
  const networkFilter = useStore((s) => s.networkFilter);
  const network = graph && networkIndex(graph);
  const statusFilter = useStore((s) => s.statusFilter);
  const categories = useStore((s) => s.categories);
  const hiddenTypes = useStore((s) => s.hiddenTypes);
  const tagFilters = useStore((s) => s.tagFilters);
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const locate = useStore((s) => s.locate);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [sortBy, setSortBy] = useState<'name' | 'status' | 'traffic'>('status');

  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const byType = new Map<ResourceType, ResourceNode[]>();
    for (const n of graph?.nodes ?? []) {
      if (!categories[n.category] || hiddenTypes.has(n.type)) continue;
      if (networkFilter && !matchesNetwork(network!.get(n.id)!, networkFilter)) continue;
      if (!matchesResource(n, q, tagFilters, statusFilter)) continue;
      const list = byType.get(n.type) ?? [];
      list.push(n);
      byType.set(n.type, list);
    }
    const rank: Record<Status, number> = { critical: 0, warning: 1, healthy: 2, inactive: 3, unknown: 4 };
    for (const list of byType.values()) {
      list.sort((a, b) => {
        if (sortBy === 'traffic') return (metrics?.traffic[b.id] ?? -1) - (metrics?.traffic[a.id] ?? -1) || a.name.localeCompare(b.name);
        if (sortBy === 'status') return rank[a.status] - rank[b.status] || a.name.localeCompare(b.name);
        return a.name.localeCompare(b.name);
      });
    }
    return byType;
  }, [graph, categories, hiddenTypes, tagFilters, q, sortBy, metrics, statusFilter, network, networkFilter]);

  const { degree, links } = useMemo(() => {
    const degree = new Map<string, number>();
    for (const rows of groups.values()) for (const n of rows) degree.set(n.id, 0);
    let links = 0;
    for (const { source, target } of graph?.edges ?? []) {
      if (!degree.has(source) || !degree.has(target)) continue;
      degree.set(source, degree.get(source)! + 1);
      degree.set(target, degree.get(target)! + 1);
      links++;
    }
    return { degree, links };
  }, [graph, groups]);
  if (!graph) return null;
  const total = [...groups.values()].reduce((a, l) => a + l.length, 0);
  const statusTotals: Record<Status, number> = { healthy: 0, warning: 0, critical: 0, inactive: 0, unknown: 0 };
  for (const l of groups.values()) for (const n of l) statusTotals[n.status] += 1;

  return (
    <div className="typeview">
      <div className="tv-summary">
        <div className="tile"><div className="tile-value">{total.toLocaleString(locale())}</div><div className="tile-label">{q || tagFilters.length || statusFilter || networkFilter ? uiText("직접 일치") : uiText("자원")}</div></div>
        <div className="tile"><div className="tile-value">{links.toLocaleString(locale())}</div><div className="tile-label">{uiText("결과 내 관계")}</div></div>
        <div className="tile st-critical"><div className="tile-value">{statusTotals.critical}</div><div className="tile-label">{uiText("위험")}</div></div>
        <div className="tile st-warning"><div className="tile-value">{statusTotals.warning}</div><div className="tile-label">{uiText("주의")}</div></div>
        <div className="tile"><div className="tile-value">{fmtRelative(graph.collectedAt)}</div><div className="tile-label">{uiText("마지막 수집")}</div></div>
        <div className="tv-sort" role="group" aria-label={uiText("정렬")}>
          {(['status', 'traffic', 'name'] as const).map((k) => (
            <button key={k} type="button" className={`seg ${sortBy === k ? 'on' : ''}`} aria-pressed={sortBy === k} onClick={() => setSortBy(k)}>
              {k === 'status' ? uiText('상태순') : k === 'traffic' ? uiText('활동량순') : uiText('이름순')}
            </button>
          ))}
        </div>
      </div>

      {CATEGORY_ORDER.filter((c) => categories[c]).map((c) => {
        const types = TYPES_BY_CATEGORY[c].filter((t) => groups.get(t)?.length);
        if (!types.length) return null;
        return (
          <section key={c} className={`tv-cat cat-${c}`}>
            <h2 className="tv-cat-title"><span className="cat-swatch" />{uiText(CATEGORY_LABEL[c] ?? '')}</h2>
            {types.map((t) => {
              const list = groups.get(t)!;
              const meta = TYPE_META[t];
              const counts: Partial<Record<Status, number>> = {};
              for (const n of list) counts[n.status] = (counts[n.status] ?? 0) + 1;
              const shown = (pages[t] ?? 1) * PAGE;
              return (
                <section key={t} className="tv-type">
                  <header className="tv-type-head">
                    <span className="tv-type-icon"><TypeIcon type={t} size={16} /></span>
                    <h3>{uiText(meta.label ?? '')}</h3>
                    <span className="tv-type-count tnum">{list.length}</span>
                    <div className="status-bar small" role="img" aria-label={STATUS_ORDER.filter((s) => counts[s]).map((s) => `${uiText(STATUS_LABEL[s] ?? '')} ${counts[s]}`).join(', ')}>
                      {STATUS_ORDER.filter((s) => counts[s]).map((s) => <span key={s} className={`status-seg st-${s}`} style={{ flex: counts[s] }} />)}
                    </div>
                    <span className="tv-type-legend">{STATUS_ORDER.filter((s) => counts[s]).map((s) => <span key={s} className={`st-${s}`}><span className="status-dot" />{uiText(STATUS_LABEL[s] ?? '')} {counts[s]}</span>)}</span>
                  </header>
                  <table className="tv-table">
                    <thead>
                      <tr><th>{uiText("이름")}</th><th>{uiText("식별자")}</th><th>{uiText("상태")}</th><th>{uiText(meta.keyProp ?? '속성')}</th><th title={uiText("결과 내 관계")}>{uiText("관계")}</th><th>{uiText("주요 지표 · 조회 기간")}</th></tr>
                    </thead>
                    <tbody>
                      {list.slice(0, shown).map((n) => {
                        const keyVal = meta.keyProp ? n.props[meta.keyProp] : undefined;
                        return (
                          <tr key={n.id} className={n.id === selectedId ? 'selected' : ''} onClick={() => select(n.id)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') select(n.id); }}>
                            <td className="tv-name">
                              <span className="tv-name-text" title={n.name}>{n.name}</span>
                              {n.alarms?.length ? <span className="rnode-alarm">{n.alarms.length}</span> : null}
                              <button type="button" className="tv-locate" title={uiText("지도에서 보기")} aria-label={uiText`${n.name} 지도에서 보기`} onClick={(e) => { e.stopPropagation(); locate(n.id); }}>
                                <LocateFixed size={13} />
                              </button>
                              <NetworkBadges info={network!.get(n.id)!}/>
                            </td>
                            <td className="mono tv-id" title={n.arn ?? n.nativeId}>{n.nativeId.length > 36 ? `…${n.nativeId.slice(-34)}` : n.nativeId}</td>
                            <td><StatusDot status={n.status} showLabel label={n.statusLabel ?? undefined} /></td>
                            <td className="tv-prop">{keyVal != null ? fmtProp(keyVal,meta.keyProp) : '–'}</td>
                            <td className="tnum">{degree.get(n.id) ?? 0}</td>
                            <td className="tv-trend">
                              <PrimaryMetric node={n} series={metrics?.series[n.id]} failed={failed}/>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {list.length > shown && (
                    <button type="button" className="tv-more" onClick={() => setPages((p) => ({ ...p, [t]: (p[t] ?? 1) + 1 }))}>
                      <ChevronDown size={13} /> {Math.min(PAGE, list.length - shown)}{uiText("개 더 보기 ")}<span className="muted">({list.length - shown}{uiText("개 남음)")}</span>
                    </button>
                  )}
                </section>
              );
            })}
          </section>
        );
      })}
      {total === 0 && <div className="tv-empty">{uiText("조건에 맞는 자원이 없습니다. 검색어, 태그, 필터를 조정하세요.")}</div>}
    </div>
  );
}
