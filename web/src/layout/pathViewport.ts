export interface Point { x:number; y:number }
export interface PathBounds {
  width: number;
  height: number;
  start: Point;
  branches: Point[];
  space: boolean;
}

// The 60-resource limit still allows 59 isometric rows in a short window.
export const MIN_ZOOM = 0.01;

export function pathViewport(bounds: PathBounds, viewWidth:number, viewHeight:number, focus?:Point, fitAll = false) {
  const {width,height,start,branches,space} = bounds;
  const fit = Math.min(viewWidth / width, viewHeight / height, 1);
  const neighbor = focus ?? branches.reduce((best,p) =>
    Math.abs(p.y-start.y) < Math.abs(best.y-start.y) ? p : best, branches[0] ?? start);
  const anchor = focus ?? start;
  const frameWidth = Math.abs(neighbor.x-anchor.x) + (space ? 250 : 210);
  const frameHeight = Math.abs(neighbor.y-anchor.y) + (space ? 228 : 138);
  const zoom = Math.max(MIN_ZOOM, fitAll ? fit : Math.min(Math.max(0.85, fit), viewWidth/frameWidth, viewHeight/frameHeight));
  const offset = (available: number, size: number, point: number) => {
    const remaining = available - size * zoom;
    if (remaining >= 0) return remaining / 2;
    return Math.max(remaining, Math.min(0, available / 2 - point * zoom));
  };
  return {
    x:offset(viewWidth,width,(anchor.x+neighbor.x)/2),
    y:offset(viewHeight,height,(anchor.y+neighbor.y)/2+(space ? 22 : 14)),
    zoom,
  };
}

export function offscreenBranches({branches,space}: PathBounds, [x,y,zoom]:number[], width:number, height:number) {
  // Match the clickable .path-card in paths.css, not its optional badges or placement plate.
  const top = space ? 23 : -46, bottom = space ? 91 : 46;
  return branches.filter(p => x+(p.x-94)*zoom < 0 || x+(p.x+94)*zoom > width ||
    y+(p.y+top)*zoom < 0 || y+(p.y+bottom)*zoom > height).length;
}
