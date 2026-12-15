import { useMemo } from 'react';
import { Activity, TriangleAlert } from 'lucide-react';
import type { ResourceGraph } from '@orrery/shared';
import { fmtDateTime } from '../components/format';
import { locale, uiText, useLanguage } from '../i18n';
import { metricCounts, metricResult } from '../model/graphMetrics';
import { useStore } from '../model/store';

export function GraphMetrics({ graph }: { graph: ResourceGraph }) {
  useLanguage();
  const bundle = useStore(s => s.metrics);
  const error = useStore(s => s.metricsError);
  const loading = useStore(s => s.metricsLoading);
  const collecting = useStore(s => s.loading.active);
  const lastSuccess = useStore(s => s.metricsSucceededAt);
  const { resources, queries } = useMemo(() => metricCounts(graph), [graph]);
  const result = useMemo(() => bundle && metricResult(bundle), [bundle]);
  const problem = error || (result && result.outcome !== 'complete');
  const status = loading ? uiText('지표 조회 중')
    : error ? [uiText('지표 조회 실패'), uiText(error), bundle && uiText('이전 값 유지')].filter(Boolean).join(' · ')
    : !result ? ''
    : result.outcome === 'complete' ? uiText('조회 성공')
    : [result.outcome === 'partial' ? uiText('부분 실패') : uiText('조회 실패'), uiText(result.reason ?? '')].filter(Boolean).join(' · ');
  const button = loading ? uiText('지표 조회 중') : problem ? uiText('전체 지표 다시 조회') : uiText('전체 지표 조회');
  return <div className="graph-metrics">
    <div className="graph-result" role="status">
      {problem && !loading && <TriangleAlert size={14} aria-hidden/>}
      {status && <span className="graph-message" tabIndex={problem ? 0 : undefined} title={status}>{status}</span>}
      {lastSuccess && <span>{uiText`마지막 성공 ${fmtDateTime(lastSuccess)}`}</span>}
    </div>
    <div className="graph-scope" id="graph-scope">
      {queries ? <><span className="tnum">{uiText`자원 ${resources.toLocaleString(locale())}개 · 지표 ${queries.toLocaleString(locale())}개`}</span>
        <span>{uiText('필터 미적용 · 비용 발생 가능')}</span></> : uiText('조회 가능한 지표가 없습니다.')}
    </div>
    <button type="button" className="btn small" onClick={() => void useStore.getState().loadMetrics(true)}
      aria-describedby="graph-scope" disabled={collecting || loading || !queries}>
      <Activity size={14} className={loading ? 'spin' : ''} aria-hidden/>{button}
    </button>
  </div>;
}
