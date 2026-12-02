/**
 * Moves a soft light across the table under the pointer. It only writes CSS
 * variables, at most once per frame, so React never re-renders and dnd-kit
 * transforms are untouched. Returns a cleanup function.
 */
export function installSpotlight(root: Document = document): () => void {
  let frame = 0;
  let last: PointerEvent | null = null;

  const paint = () => {
    frame = 0;
    const target = last?.target;
    if (!last || !(target instanceof Element)) return;
    const table = target.closest<HTMLElement>("[data-testid^='table-']");
    if (!table) return;
    const box = table.getBoundingClientRect();
    // The canvas is scaled, so convert screen pixels back to the table's own pixels.
    const scale = box.width / table.offsetWidth || 1;
    table.style.setProperty('--mx', `${(last.clientX - box.left) / scale}px`);
    table.style.setProperty('--my', `${(last.clientY - box.top) / scale}px`);
  };

  const onMove = (event: PointerEvent) => {
    last = event;
    frame ||= requestAnimationFrame(paint);
  };

  root.addEventListener('pointermove', onMove, { passive: true });

  return () => {
    root.removeEventListener('pointermove', onMove);
    cancelAnimationFrame(frame);
  };
}
