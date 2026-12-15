import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Background, ReactFlow, ReactFlowProvider, ViewportPortal, useReactFlow, useStore as useFlowStore } from '@xyflow/react';
import { Minus, Plus, LocateFixed } from 'lucide-react';
import { uiText } from '../i18n';
import { MIN_ZOOM, offscreenBranches, pathViewport, type PathBounds } from '../layout/pathViewport';

const MAX_ZOOM = 2.2;
const percent = (scale: number) => Math.round(scale * 100);

interface PathViewportProps extends PathBounds {
  focus?: { x: number; y: number };
  locateSeq?: number;
  children: ReactNode;
  footer: ReactNode;
}

// Keep the path layout in drawing coordinates. React Flow handles the same
// drag, wheel and pinch gestures as the full map, even for a single resource.
export function PathViewport(props: PathViewportProps) {
  return <ReactFlowProvider><PathCanvas {...props}/></ReactFlowProvider>;
}

function PathCanvas(props: PathViewportProps) {
  const { width, height, focus, locateSeq, children, footer, start, branches, space } = props;
  const flow = useReactFlow();
  const viewWidth = useFlowStore(s => s.width);
  const viewHeight = useFlowStore(s => s.height);
  const zoom = useFlowStore(s => percent(s.transform[2]));
  const outside = useFlowStore(s => offscreenBranches(props, s.transform, s.width, s.height));
  const framing = useRef<'start'|'fit'|'manual'>('start');
  const lastLocate = useRef(locateSeq);

  // Only reframe for layout or selection changes. A live pan or zoom must not
  // keep snapping the viewport back to the resource that opened the map.
  useLayoutEffect(() => {
    if (!flow.viewportInitialized || !viewWidth || !viewHeight) return;
    if (lastLocate.current !== locateSeq) {
      lastLocate.current = locateSeq;
      if (locateSeq != null) framing.current = 'start';
    }
    if (framing.current === 'manual') return;
    void flow.setViewport(pathViewport(props, viewWidth, viewHeight, focus, framing.current === 'fit'));
  }, [flow, width, height, viewWidth, viewHeight, space, start.y, focus?.x, focus?.y, locateSeq]);

  const changeZoom = (delta: number) => {
    framing.current = 'manual';
    void flow.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (zoom + delta) / 100)));
  };
  const reset = (mode: 'fit'|'start') => {
    framing.current = mode;
    void flow.setViewport(pathViewport(props, viewWidth, viewHeight, undefined, mode === 'fit'));
  };

  return <>
    <div className="path-viewport">
      <ReactFlow minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM} panOnDrag zoomOnScroll zoomOnPinch
        onMoveStart={event => { if (event) framing.current = 'manual'; }}
        deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}>
        <Background gap={20} size={1} color="var(--line)"/>
        <ViewportPortal>{children}</ViewportPortal>
      </ReactFlow>
    </div>
    <footer className="path-footer">
      {footer}
      <strong>{uiText`바로 연결 ${branches.length}개`} · {uiText`화면 밖 분기 ${outside}개`}</strong>
      <div>
        <button type="button" className="icon-btn" aria-label={uiText('축소')} disabled={zoom <= percent(MIN_ZOOM)} onClick={() => changeZoom(-10)}><Minus size={15}/></button>
        <button type="button" onClick={()=>reset('fit')} title={uiText('화면에 맞추기')}>{uiText('전체 맞춤')} {zoom}%</button>
        <button type="button" className="icon-btn" aria-label={uiText('확대')} disabled={zoom >= percent(MAX_ZOOM)} onClick={() => changeZoom(10)}><Plus size={15}/></button>
        <button type="button" className="icon-btn" aria-label={uiText('시작점으로 돌아가기')} title={uiText('시작점으로 돌아가기')} onClick={()=>reset('start')}><LocateFixed size={16}/></button>
      </div>
    </footer>
  </>;
}
