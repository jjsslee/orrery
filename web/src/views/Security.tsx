import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronRight, CircleAlert, CircleHelp, Info, LocateFixed, Search, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import type { ResourceGraph, ResourceNode, WafRule } from '@orrery/shared';
import { uiText, useLanguage } from '../i18n';
import { SecurityEvidence } from '../components/SecurityEvidence';
import { securityGroups, securityRows, type SecurityRow, type SecurityState } from '../model/security';
import { useStore } from '../model/store';
import { TYPE_META } from '../model/types';
import { TypeBadge } from '../components/TypeIcon';
import { fmtDateTime } from '../components/format';

const states = ['gap','review','unknown','observed'] as const;
const stateText = (state: SecurityState) => ({
  gap:uiText('적용 누락 후보'), review:uiText('검토 필요'), unknown:uiText('미확인'), observed:uiText('설정 확인')
})[state];
const label = (row: SecurityRow) => row.node.name + (row.stage ? ' / ' + row.stage : '');
function State({ state }: { state: SecurityState }) {
  return <span className={`sec-state ${state}`}>
    {state==='gap' && <TriangleAlert size={15} aria-hidden/>}
    {state==='review' && <CircleAlert size={15} aria-hidden/>}
    {stateText(state)}
  </span>;
}
function Resource({ row }: { row: SecurityRow }) {
  return <><TypeBadge type={row.node.type} /><span className="sec-label"><b title={label(row)}>{label(row)}</b><small>{uiText(TYPE_META[row.node.type].label)}</small></span></>;
}
function ruleText(rule: WafRule) {
  return [rule.name, rule.action, rule.condition, ...rule.overrides?.map(o => o.name + ' ' + o.action) ?? []].join(' ');
}
function PagedRows({ rows, size, label, children }: {
  rows: SecurityRow[]; size: number; label: string; children: (page: SecurityRow[]) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(rows.length / size) - 1);
  const current = Math.min(page, last);
  const start = current * size;
  const end = Math.min(rows.length, start + size);
  const controls = useRef<HTMLElement>(null);
  const move = (to: number) => {
    setPage(to);
    const nav = controls.current!;
    nav.nextElementSibling?.scrollTo(0, 0);
    nav.scrollIntoView({block:'nearest'});
  };
  return <>
    {last > 0 && <nav className="sec-pages" aria-label={label} ref={controls}>
      <span className="tnum" aria-live="polite">{start+1}–{end} / {rows.length}</span>
      <button type="button" className="btn small" disabled={!current} onClick={()=>move(0)}>{uiText('처음')}</button>
      <button type="button" className="btn small" disabled={!current} onClick={()=>move(current-1)}>{uiText('이전')}</button>
      <button type="button" className="btn small" disabled={current===last} onClick={()=>move(current+1)}>{uiText('다음')}</button>
      <button type="button" className="btn small" disabled={current===last} onClick={()=>move(last)}>{uiText('마지막')}</button>
    </nav>}
    {children(rows.slice(start, end))}
  </>;
}

export function Security({ graph, openPolicy }: {graph:ResourceGraph; openPolicy:(id:string)=>void}) {
  const language = useLanguage();
  const selected = useStore(s => s.selectedId);
  const { select, locate } = useStore.getState();
  const [group, setGroup] = useState<SecurityRow['group']>();
  const [state, setState] = useState<SecurityState>();
  const [query, setQuery] = useState('');
  const rows = useMemo(() => securityRows(graph), [graph,language]);
  const entries = rows.filter(row => row.group === 'WAF 연결').sort((a,b) => Number(!!b.policies?.length) - Number(!!a.policies?.length));
  const inventory = useRef<HTMLElement>(null);
  const checks = rows.filter(row => row.state !== 'observed');
  const q = query.trim().toLowerCase();
  const matched = rows.filter(row => (!group || row.group === group) && (!q ||
    [label(row),row.node.nativeId,uiText(TYPE_META[row.node.type].label),uiText(row.group),row.summary,row.reason,...(row.details ?? []),
      ...(row.endpoints ?? []), ...(row.node.wafRules?.map(ruleText) ?? []), ...(row.policies?.map(a => a.name) ?? [])].join(' ').toLowerCase().includes(q)));
  const results = state ? matched.filter(r => r.state === state) : matched;
  const failed = graph.reports.filter(r => !r.ok && ['waf','waf-edge','edge','appsync','security','ec2','elb','s3','efs','rds','certificates','certificates-edge'].includes(r.collector));
  const open = (row:SecurityRow) => row.node.type === 'waf-acl' ? openPolicy(row.node.id) : select(row.node.id);
  const key = (row:SecurityRow) => [row.node.id,row.stage,row.summary].join('|');
  const policyButton = (acl:ResourceNode) => <button key={acl.id} type="button" className="sec-acl" onClick={() => openPolicy(acl.id)}>
    <ShieldCheck size={17}/><span className="sec-label"><b>{acl.name}</b><small>{uiText('규칙 수')} {acl.props['규칙 수'] ?? '—'} · {uiText('기본 동작')} {acl.props['기본 동작'] ?? '—'}</small></span>
    <ChevronRight size={15}/></button>;
  return <div className="security-view">
    <header className="sec-title"><h1>{uiText('보안 현황')}</h1>
      <span>{graph.region} + {uiText('글로벌')} · {fmtDateTime(graph.collectedAt)}</span>
    </header>
    {(failed.length > 0 || graph.collectionBudget?.exhausted) && <div className="sec-notice" role="status">
      <TriangleAlert size={15}/>{uiText('일부 수집에 실패했습니다. 조회되지 않은 자원은 목록과 집계에서 빠질 수 있습니다.')} {failed.map(r=>r.collector).join(', ')}
    </div>}
    <div className="sec-overview">
      <section>
        <header><h2>{uiText('WAF 연결 현황')}</h2><span>{uiText('진입점')} {entries.length}</span>
          <button type="button" className="sec-shortcut" onClick={()=>{
            setGroup('WAF 연결'); setState('gap'); setQuery('');
            inventory.current?.scrollIntoView({block:'start'});
          }}>{uiText('적용 누락 후보')} {entries.filter(row => row.state === 'gap').length}<ChevronRight size={14}/></button>
        </header>
        <PagedRows rows={entries} size={10} label={uiText('WAF 연결 현황')}>{page =>
          <div className="sec-scroll sec-links">
            {!entries.length && <p>{uiText('수집된 WAF 점검 대상이 없습니다.')}</p>}
            {page.map(row => <div className="sec-link" key={key(row)}>
              <button type="button" onClick={() => select(row.node.id)}><Resource row={row}/></button>
              <span className={`sec-wire ${row.policies?.length ? 'connected' : row.state}`} />
              {row.policies?.length ? <div className="sec-policies">{row.policies.map(policyButton)}</div> :
                <button type="button" title={row.reason} className={`sec-outcome ${row.state}`} onClick={() => select(row.node.id)}>{row.summary}<ChevronRight size={14}/></button>}
            </div>)}
          </div>
        }</PagedRows>
      </section>
      <section>
        <header><h2>{uiText('확인할 설정')}</h2><span>{uiText('검토 필요')} {rows.filter(r => r.state === 'review').length} · {uiText('미확인')} {rows.filter(r => r.state === 'unknown').length}</span></header>
        <PagedRows rows={checks} size={10} label={uiText('확인할 설정')}>{page =>
          <div className="sec-scroll">
            {!checks.length && <p>{uiText('수집된 설정에서 검토 항목이 없습니다.')}</p>}
            {page.map(row => <button key={key(row)} type="button" className="sec-check" onClick={() => open(row)}>
              <TypeBadge type={row.node.type}/><span className="sec-label"><b>{row.summary}</b><small title={label(row)}>{label(row)}</small></span><State state={row.state}/><ChevronRight size={15}/>
            </button>)}
          </div>
        }</PagedRows>
      </section>
    </div>
    <section className="sec-inventory" ref={inventory}>
      <header>
        <h2>{uiText('보안 설정')} <span>{results.length}</span></h2>
        <div className="sec-filter">
          <button type="button" aria-pressed={!group} onClick={()=>setGroup(undefined)}>{uiText('전체')}</button>
          {securityGroups.map(g => <button key={g} type="button" aria-pressed={group===g} onClick={()=>{
            setGroup(g);
            if (state==='gap' && g!=='WAF 연결' && g!=='데이터') setState(undefined);
          }}>{uiText(g)}</button>)}
        </div>
        <label className="search"><Search size={15}/><input type="search" value={query} placeholder={uiText('자원·정책·주소 검색')} aria-label={uiText('자원·정책·주소 검색')} onChange={e => setQuery(e.target.value)}/></label>
      </header>
      <div className="sec-filter sec-results" role="group" aria-label={uiText('확인 결과')}>
        <button type="button" aria-pressed={!state} onClick={() => setState(undefined)}>{uiText('전체 결과')} {matched.length}</button>
        {states.map(s => <button key={s} type="button" aria-pressed={s===state} onClick={()=>setState(s===state ? undefined : s)}>
          <State state={s}/> {matched.filter(r=>r.state===s).length}</button>)}
      </div>
      <p className="sec-help"><Info size={14}/>{uiText('활성 CloudFront와 공개형 ALB·REST 스테이지·GraphQL의 WAF, S3 버킷 차단, RDS·EBS·EFS 저장 암호화를 점검합니다. 후보는 정책 위반이나 실제 노출을 의미하지 않습니다.')}</p>
      {results.some(row=>row.endpoints?.length) && <p className="sec-help"><Info size={14}/>{uiText('주소를 누르면 브라우저에서 열립니다. REST API는 스테이지까지 포함합니다. 경로·GET 메서드·인증 설정에 따라 WAF가 없어도 403이 나올 수 있습니다.')}</p>}
      <PagedRows key={JSON.stringify([group,state,q])} rows={results} size={25} label={uiText('보안 설정')}>{page =>
        <div className="sec-table">
          <div className="sec-line sec-columns"><span>{uiText('자원')}</span><span>{uiText('주요 설정')}</span><span>{uiText('판단 근거')}</span><span>{uiText('확인 결과')}</span></div>
          {page.map(row => <div key={key(row)} className={`sec-line ${selected===row.node.id?'picked':''}`}>
            <button className="sec-resource" type="button" onClick={()=>open(row)}><Resource row={row}/></button>
            <div>{row.summary}
              {row.node.type === 'waf-acl' && <button className="link-btn" type="button" onClick={()=>open(row)}>{uiText('WAF 정책 보기')}</button>}
              {row.policies?.map(acl => <button className="link-btn" key={acl.id} type="button" onClick={() => openPolicy(acl.id)}>{uiText('WAF 정책 보기')} · {acl.name}</button>)}
            </div>
            <SecurityEvidence row={row}/>
            <State state={row.state}/>
            <button className="icon-btn" type="button" title={uiText('지도에서 보기')} aria-label={uiText`${label(row)} 지도에서 보기`} onClick={()=>locate(row.node.id)}><LocateFixed size={16}/></button>
          </div>)}
          {!results.length && <p role="status">{uiText('현재 조건에 맞는 보안 설정이 없습니다.')}</p>}
        </div>
      }</PagedRows>
    </section>
  </div>;
}

function actionText(action: WafRule['action']) {
  if (action === 'GROUP') return uiText('그룹 규칙 따름');
  if (action === 'GROUP_COUNT') return uiText('그룹 결과 COUNT');
  if (action === 'UNKNOWN') return uiText('미확인');
  return action;
}
export function WafPolicyDialog({ graph, acl, close }: {graph:ResourceGraph;acl:ResourceNode;close:()=>void}) {
  useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const [query,setQuery] = useState('');
  const locate = useStore(s=>s.locate);
  useEffect(() => { ref.current?.showModal(); }, []);
  const attached = new Set(graph.edges.filter(e=>e.kind==='attached' && e.target===acl.id).map(e=>e.source));
  const rules = acl.wafRules?.filter(r => ruleText(r).toLowerCase().includes(query.trim().toLowerCase()));
  return <dialog className="waf-dialog" ref={ref} aria-labelledby="policy-title" onClose={close}
    onClick={e=>{ if(e.target === e.currentTarget) e.currentTarget.close(); }}>
    <div>
      <header>
        <ShieldCheck size={23}/>
        <div><small>{uiText('WAF 정책')} · {acl.props['범위']} · {acl.region}</small><h2 id="policy-title">{acl.name}</h2></div>
        <button className="icon-btn" type="button" onClick={()=>ref.current?.close()} aria-label={uiText('닫기')}><X size={18}/></button>
      </header>
      <div className="waf-targets">{uiText('확인된 연결 자원')} {attached.size}
        {graph.nodes.filter(n=>attached.has(n.id)).map(n=>{
          const stages = n.wafStages?.filter(s=>s.webAclArn && s.webAclArn===acl.arn).map(s=>s.name);
          return <button key={n.id} type="button" onClick={()=>{ref.current?.close();locate(n.id);}}>
            <TypeBadge type={n.type} size="s"/>{n.name}{stages?.length ? ' / '+stages.join(', ') : ''}<ArrowRight size={13}/></button>;
        })}
      </div>
      <div className="waf-filter"><b>{uiText('규칙 수')} {acl.wafRules?.length ?? '—'}</b>
        <span>{uiText('기본 동작')} <strong>{acl.props['기본 동작'] ?? '—'}</strong></span>
        <label className="search"><Search size={14}/><input type="search" placeholder={uiText('규칙·조건·동작 검색')} aria-label={uiText('규칙·조건·동작 검색')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      </div>
      <div className="waf-list">
        <div className="waf-rule sec-columns"><span>{uiText('우선순위')}</span><span>{uiText('규칙 이름')}</span><span>{uiText('조건 요약')}</span><span>{uiText('동작')}</span></div>
        {rules?.map((rule,i)=><div className="waf-rule" key={rule.name+i}>
          <span className="mono">{rule.priority ?? '—'}</span><b>{rule.name}</b>
          <div>{rule.condition}
            {rule.overrides?.map((o,j)=><small key={j}>{uiText('개별 동작 변경')} · {o.name} → {actionText(o.action)}</small>)}
          </div>
          <span className={`waf-action ${rule.action}`}>{actionText(rule.action)}</span>
        </div>)}
        {!rules?.length && <p><CircleHelp size={16}/>{!rules ? uiText('규칙 상세를 확인하지 못했습니다. 다시 수집하거나 조회 권한을 확인하세요.') :
          acl.wafRules?.length ? uiText('검색 결과가 없습니다.') : uiText('등록된 규칙이 없습니다.')}</p>}
      </div>
      <p className="sec-help"><Info size={15}/>{uiText('낮은 번호부터 평가합니다. COUNT는 집계 후 다음 규칙을 평가하고, 최종 결정이 없으면 기본 동작을 적용합니다. 규칙 그룹은 참조와 동작 변경만 표시합니다.')}</p>
    </div>
  </dialog>;
}
