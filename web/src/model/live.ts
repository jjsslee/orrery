/** Live-mode cadence. Status passes use only free Describe/List calls; metrics are never auto-refreshed. */
export const LIVE_STATUS_MS = 2 * 60_000;
export const LIVE_GRAPH_MS = 10 * 60_000;

export function startLiveRefresh(status: () => void, graph: () => void) {
  status();
  let elapsed = 0;
  const timer = setInterval(() => {
    elapsed += LIVE_STATUS_MS;
    if (elapsed < LIVE_GRAPH_MS) return status();
    elapsed = 0;
    graph();
  }, LIVE_STATUS_MS);
  return () => clearInterval(timer);
}
