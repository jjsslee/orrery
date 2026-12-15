// React Flow's own key handler updates its internal selection but skips the app's onNodeClick.
export function activateFlowNode(
  event: Pick<KeyboardEvent,'key'|'repeat'|'preventDefault'|'stopPropagation'>,
  target: Pick<HTMLElement,'matches'|'click'>,
) {
  if ((event.key !== 'Enter' && event.key !== ' ') || !target.matches('.react-flow__node[role=button]')) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) target.click();
}
