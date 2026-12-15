import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Background, ReactFlow, ReactFlowProvider, ViewportPortal, useReactFlow, useStore as useFlowStore } from '@xyflow/react';
import { Minus, Plus } from 'lucide-react';
import { uiText } from '../i18n';

const MIN_ZOOM = 0.04, MAX_ZOOM = 2.2;
const percent = (scale: number) => Math.round(scale * 100);

interface PathViewportProps {
  width: number;
  height: number;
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

function PathCanvas({ width, height, focus, locateSeq, children, footer }: PathViewportProps) {
  const flow = useReactFlow();
  const viewWidth = useFlowStore(s => s.width);
  const viewHeight = useFlowStore(s => s.height);
  const zoom = useFlowStore(s => percent(s.transform[2]));
  const manual = useRef(false);
  const fit = Math.max(MIN_ZOOM, Math.min(viewWidth / width, viewHeight / height, 1));

  // Only reframe for layout or selection changes. A live pan or zoom must not
  // keep snapping the viewport back to the resource that opened the map.
  useLayoutEffect(() => {
    if (!flow.viewportInitialized || !viewWidth || !viewHeight) return;
    const scale = manual.current ? flow.getZoom() : Math.max(0.85, fit);
    const offset = (available: number, size: number, point?: number) => {
      const remaining = available - size * scale;
      if (remaining >= 0) return remaining / 2;
      return point == null ? 0 : Math.max(remaining, Math.min(0, available / 2 - point * scale));
    };
    void flow.setViewport({
      x: offset(viewWidth, width, focus?.x),
      y: offset(viewHeight, height, focus?.y),
      zoom: scale,
    });
  }, [flow, width, height, viewWidth, viewHeight, fit, focus?.x, focus?.y, locateSeq]);

  const changeZoom = (delta: number) => {
    manual.current = true;
    void flow.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (zoom + delta) / 100)));
  };
  const reset = () => {
    manual.current = false;
    void flow.setViewport({ x: (viewWidth - width * fit) / 2, y: (viewHeight - height * fit) / 2, zoom: fit });
  };

  return <>
    <div className="path-viewport">
      <ReactFlow minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM} panOnDrag zoomOnScroll zoomOnPinch
        onMoveStart={event => { if (event) manual.current = true; }}
        deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}>
        <Background gap={20} size={1} color="var(--line)"/>
        <ViewportPortal>{children}</ViewportPortal>
      </ReactFlow>
    </div>
    <footer className="path-footer">
      {footer}
      <div>
        <button type="button" className="icon-btn" aria-label={uiText('축소')} disabled={zoom <= percent(MIN_ZOOM)} onClick={() => changeZoom(-10)}><Minus size={15}/></button>
        <button type="button" onClick={reset} title={uiText('화면에 맞추기')}>{zoom}%</button>
        <button type="button" className="icon-btn" aria-label={uiText('확대')} disabled={zoom >= percent(MAX_ZOOM)} onClick={() => changeZoom(10)}><Plus size={15}/></button>
      </div>
    </footer>
  </>;
}
