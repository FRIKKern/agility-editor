// The selection can span several lines. Follow the moving end, including a drag back towards the start.
/** @param {HTMLElement} box @param {DOMRect} rect @param {number} [release] */
export function selectedLine(box, rect, release) {
  const s = box.ownerDocument.getSelection();
  if (s?.rangeCount && box.contains(s.focusNode) && box.contains(s.anchorNode) && !s.isCollapsed) {
    const range = s.getRangeAt(0);
    const lines = [...range.getClientRects()].filter(r => r.width && r.height);
    const at = lines.find(r => release >= r.top && release <= r.bottom);
    const backwards = s.focusNode === range.startContainer && s.focusOffset === range.startOffset;
    if (lines.length) return at ?? lines[backwards ? 0 : lines.length - 1];
  }
  return rect;
}

/** @param {HTMLElement} box @param {number} middle @param {number} height */
export function beside(box, middle, height) {
  const doc = box.ownerDocument, view = doc.defaultView;
  const block = box.closest('[data-block-id]') ?? box;
  const column = box.getBoundingClientRect(), top = middle - 17, bottom = top + height;
  const left = column.right + 20;
  let right = doc.documentElement.clientWidth || view.innerWidth;
  if (top < 0 || bottom > view.innerHeight || right - left < 98) return;
  const canvas = box.closest('[data-slot=agility-canvas]');
  if (canvas) right = Math.min(right, canvas.getBoundingClientRect().right);
  for (const el of doc.querySelectorAll('[data-block-id], .inspector, .top, [data-slot=agility-bar]')) {
    if (el === block || el.contains(box)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > left && r.top < bottom && r.bottom > top) right = Math.min(right, r.left);
  }
  if (right - left >= 98) return { left, top, room: right - left };
}
