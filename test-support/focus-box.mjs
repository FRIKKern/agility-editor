// A focus ring and the whole control or block, unobscured at its top and bottom edges.
export const FOCUS_BOX = `(() => {
  const active = document.activeElement;
  const r = active.getBoundingClientRect();
  const style = getComputedStyle(active);
  const points = (start, end) => [start + 6, (start + end) / 2, end - 6];
  return {
    name: active.dataset.blockId ?? active.getAttribute('aria-label') ?? active.id,
    box: [r.top, r.bottom, r.left, r.right].map(Math.round),
    ring: active.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none'),
    whole: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    onTop: points(r.top, r.bottom).every(y => points(r.left, r.right).every(x =>
      active.contains(document.elementFromPoint(x, y)))),
  };
})()`;
