import { uiText, useLanguage } from '../i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, LineChart, Search, GitBranch } from 'lucide-react';
import { connectionFailed, SCOPE_CHANGED, useStore } from '../model/store';
import { useMonitoringRefresh } from './useMonitoringRefresh';
import { MAX_OBSERVED, monitoringScopeChanged, useMonitoring } from '../model/monitoring';
import { ConnectionPrompt } from '../canvas/ConnectionPrompt';
import { MonitoringMetrics } from './MonitoringMetrics';
import { MonitoringResources } from './MonitoringResources';
import { MonitoringRelated } from './MonitoringRelated';
import { MonitoringSelection } from './MonitoringSelection';
import { AlarmState, MonitoringAlarmDetail } from './MonitoringAlarmDetail';

export function Monitoring() {
  useLanguage();
  const profile = useStore(s => s.profile), region = useStore(s => s.region);
  const identity = useStore(s => s.identity);
  const m = useMonitoring();
  const scope = m.alarms?.scope ?? m.resources?.scope;
  const mismatch = Boolean(identity && monitoringScopeChanged(m, identity));
  const [panel, setPanel] = useState<'find' | 'related' | null>('find');
  const [jumpRequested, setJumpRequested] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const chartKey = m.referenceResource && m.selectedResources.includes(m.referenceResource) ? m.referenceResource : m.selectedResources[0];
  const chartName = chartKey && m.resources?.resources.find(resource => resource.key === chartKey)?.name;
  const toggle = (name: 'find' | 'related') => {
    setJumpRequested(false);
    setPanel(current => current === name ? null : name);
    workspace.current?.parentElement?.scrollTo({ top: 0 });
  };
  useLayoutEffect(() => {
    if (!jumpRequested) return;
    const root = workspace.current;
    const card = root?.querySelector<HTMLElement>('.mw-card.is-reference') ?? root?.querySelector<HTMLElement>('.mw-card');
    card?.focus({ preventScroll: true });
    (card?.querySelector('.mw-metric-grid') ?? card ?? root?.querySelector('.mw-tray'))?.scrollIntoView({ block: 'start' });
    // A click immediately after adding a resource precedes even the debounced request.
    if (!card || m.metrics || m.metricsError) setJumpRequested(false);
  }, [jumpRequested, m.metrics, m.metricsError]);
  useMonitoringRefresh();
  useEffect(() => {
    if (!identity) return;
    if (mismatch) { connectionFailed(SCOPE_CHANGED); return; }
    setPanel('find');
    m.activate(profile, region);
    return () => m.deactivate();
  }, [profile, region, identity, mismatch]);
  if (!identity || mismatch) return <ConnectionPrompt />;
  const scopeKey = scope ? JSON.stringify([scope.source, scope.account, scope.region]) : `${profile}:${region}:unverified`;
  const unmapped = m.alarms?.alarms.filter((alarm) => alarm.mapping === 'unresolved') ?? [];
  const selectedUnmapped = unmapped.find((alarm) => alarm.name === m.selectedAlarm?.name && alarm.type === m.selectedAlarm.type && alarm.region === m.selectedAlarm.region);
  return <div className="monitoring">
    {m.alarmError && <div className="mw-notices"><p className="monitor-notice" role="alert">{uiText("경보 조회 문제 · 이전 결과가 포함될 수 있습니다: ")}{uiText(m.alarmError)}</p></div>}
    <div className="mw-workspace" key={scopeKey} ref={workspace} data-panel={panel}>
      <div className="mw-compact-nav" role="group" aria-label={uiText('모니터링')}>
        <button type="button" className="btn" aria-expanded={panel === 'find'} aria-controls="mw-find" onClick={() => toggle('find')}>
          <Search size={14} aria-hidden />{uiText('자원 찾기')}<ChevronDown size={14} aria-hidden />
        </button>
        <button type="button" className="btn mw-jump" title={uiText('선택한 자원 차트로 이동')} onClick={() => { setPanel(null); setJumpRequested(true); }}>
          <LineChart size={14} aria-hidden />{uiText('차트 보기')} <span className="tnum">{m.selectedResources.length}/{MAX_OBSERVED}</span>
          {chartName && <span className="mw-jump-name" title={chartName}>{chartName}</span>}
        </button>
        <button type="button" className="btn" aria-expanded={panel === 'related'} aria-controls="mw-related" onClick={() => toggle('related')}>
          <GitBranch size={14} aria-hidden />{uiText('관련 자원')}<ChevronDown size={14} aria-hidden />
        </button>
      </div>
      <MonitoringResources />
      <div className="mw-observation-column">
        <MonitoringSelection />
        <MonitoringMetrics />
        {!!unmapped.length && <details className="mw-unmapped-alarms" hidden={m.resourceLoading || m.alarmLoading}>
          <summary>{uiText("자원에 연결하지 못한 경보 ")}{unmapped.length}{uiText("개")}</summary>
          <p className="mw-hint">{uiText("조회한 자원에 연결할 수 없는 경보입니다. 관련 경보가 없다는 이유만으로 정상으로 단정하지 않습니다.")}</p>
          <ul className="mw-alarm-list">{unmapped.map((alarm) => <li key={alarm.arn ?? `${alarm.type}:${alarm.name}`}><button type="button" aria-expanded={selectedUnmapped === alarm} onClick={() => m.selectAlarm(selectedUnmapped === alarm ? undefined : alarm)}><AlarmState state={alarm.state} /><strong>{alarm.name}</strong></button></li>)}</ul>
          {selectedUnmapped && <MonitoringAlarmDetail alarm={selectedUnmapped} />}
        </details>}
        <p className="mw-footnote">{uiText("화면을 벗어나면 자동 갱신을 멈춥니다. 24시간 감지와 외부 알림은 기존 AWS 경보가 담당합니다.")}</p>
      </div>
      <MonitoringRelated />
    </div>
  </div>;
}
