import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CircleHelp, X } from 'lucide-react';
import { uiText, useLanguage } from '../i18n';
import { markTourSeen, shouldStartTour, tourSeen, tourSteps } from '../model/viewTour';
import type { ViewMode } from '../model/store';

interface TourProps { view: ViewMode; hasCleanup: boolean }

export function ViewTour({ view, hasCleanup }: TourProps) {
  useLanguage();
  const [open, setOpen] = useState(false);
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    if (!shouldStartTour()) return;
    const start = () => {
      if (document.querySelector('dialog[open]')) return;
      document.removeEventListener('close', start, true);
      setIntro(true);
      setOpen(true);
    };
    document.addEventListener('close', start, true);
    start();
    return () => document.removeEventListener('close', start, true);
  }, [view]);
  return <>
    <button type="button" className={`btn tour-trigger${!open && !tourSeen(view) ? ' unseen' : ''}`} title={uiText('이 화면 사용법 보기')}
      aria-label={uiText('사용법')} aria-haspopup="dialog" onClick={() => { setIntro(false); setOpen(true); }}>
      <CircleHelp size={15} aria-hidden/><span>{uiText('사용법')}</span>
    </button>
    {open && createPortal(<TourDialog key={String(hasCleanup)} intro={intro} view={view} hasCleanup={hasCleanup} close={() => setOpen(false)}/>, document.body)}
  </>;
}

function TourDialog({ view, hasCleanup, intro, close }: TourProps & { intro: boolean; close: () => void }) {
  const language = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const steps = tourSteps(view, hasCleanup);
  const step = steps[index];
  const last = index === steps.length - 1;

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    markTourSeen(view);
    return () => el.close();
  }, [view]);

  useLayoutEffect(() => {
    const panel = card.current!, highlight = spot.current!;
    next.current?.focus({ preventScroll: true });
    const stage = document.querySelector('.stage')!;
    let target: HTMLElement | undefined;
    const reposition = () => {
      // Monitoring remounts its workspace when the account is verified.
      const selector = step.target === '.rail .search' && window.matchMedia('(max-width: 820px)').matches
        ? '.filter-toggle' : step.target;
      let current = document.querySelector<HTMLElement>(selector) ?? undefined;
      if (!current?.getClientRects().length) {
        // A collapsed monitoring panel is reached through its visible navigation button.
        const panelId = step.target === '.mw-search' ? 'mw-find' : step.target === '.mw-related > header' ? 'mw-related' : undefined;
        current = panelId ? document.querySelector<HTMLElement>(`[aria-controls="${panelId}"]`) ?? undefined : undefined;
        if (!current?.getClientRects().length) current = undefined;
      }
      if (target !== current) {
        if (target) observer.unobserve(target);
        target = current;
        if (target) observer.observe(target);
      }
      const width = window.innerWidth, height = window.innerHeight;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      let x = (width - w) / 2, y = (height - h) / 2;
      highlight.hidden = !target;
      if (target) {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        const r = target.getBoundingClientRect();
        const left = Math.max(4, r.left - 5), right = Math.min(width - 4, r.right + 5);
        const top = Math.max(4, r.top - 5), bottom = Math.min(height - 4, r.bottom + 5);
        Object.assign(highlight.style, { left: left+'px', top: top+'px', width: right-left+'px', height: bottom-top+'px' });
        x = (left + right - w) / 2;
        if (height - bottom >= h + 26) y = bottom + 14;
        else if (top >= h + 26) y = top - h - 14;
        else if (width - right >= w + 26) x = right + 14;
        else if (left >= w + 26) x = left - w - 14;
        else y = height - bottom > top ? height - h - 12 : 12;
      }
      panel.style.left = Math.max(12, Math.min(x, width - w - 12)) + 'px';
      panel.style.top = Math.max(12, Math.min(y, height - h - 12)) + 'px';
    };
    const observer = new ResizeObserver(reposition);
    observer.observe(panel);
    observer.observe(stage);
    const changes = new MutationObserver(reposition);
    changes.observe(stage, { childList: true, subtree: true });
    window.addEventListener('resize', reposition);
    reposition();
    return () => {
      observer.disconnect();
      changes.disconnect();
      window.removeEventListener('resize', reposition);
    };
  }, [step.target, language]);

  return <dialog ref={dialog} className="view-tour" aria-labelledby="tour-title" aria-describedby="tour-body"
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.currentTarget === e.target) close(); }}>
    <div ref={spot} className="tour-spot" aria-hidden/>
    <div ref={card} className="tour-card">
      <div aria-live="polite" aria-atomic="true">
        <div className="tour-progress">
          <span>{uiText('사용법')} · {index + 1} / {steps.length}</span>
          {steps.map((s, i) => <i key={s.target} className={i <= index ? 'active' : ''}/>)}
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
      </div>
      <footer>
        {intro && index === 0
          ? <button type="button" className="tour-skip" onClick={close}>{uiText('전체 안내 건너뛰기')}</button>
          : !last && <button type="button" className="tour-skip" onClick={close}>{uiText('건너뛰기')}</button>}
        {index > 0 && <button type="button" className="btn ghost" onClick={() => setIndex(index - 1)}>{uiText('이전')}</button>}
        <button type="button" ref={next} className="btn primary" onClick={last ? close : () => setIndex(index + 1)}>
          {last ? uiText('완료') : uiText('다음')}{!last && <ArrowRight size={14} aria-hidden/>}
        </button>
      </footer>
      <button type="button" className="icon-btn tour-close" aria-label={uiText('닫기')} onClick={close}><X size={16}/></button>
    </div>
  </dialog>;
}
