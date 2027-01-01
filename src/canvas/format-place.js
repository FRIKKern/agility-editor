/** Where letters `from` to `to` of the words in a textarea are drawn, as a range tells it. A browser tells nothing of
 * them, so they are set once more in its place, and taken away before anything is drawn.
 * @param {HTMLTextAreaElement} box @param {number} from @param {number} to
 * @returns {Partial<Pick<Range, 'getBoundingClientRect' | 'getClientRects'>>} */
export function drawnIn(box, from, to) {
  const copy = box.ownerDocument.createElement('span'), range = box.ownerDocument.createRange();
  copy.dir = box.dir;
  copy.textContent = box.value;
  copy.style.cssText = `${box.style.cssText};position:absolute;visibility:hidden;white-space:pre-wrap;`
    + `overflow-wrap:break-word;width:${box.offsetWidth}px`;
  box.before(copy);
  const text = /** @type {Text} */ (copy.firstChild), at = box.getBoundingClientRect();
  range.setStart(text, from);
  range.setEnd(text, to);
  const rect = range.getBoundingClientRect?.(), rects = [...range.getClientRects?.() ?? []];
  const by = copy.getBoundingClientRect();
  copy.remove();
  const { DOMRect } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
  const moved = (/** @type {DOMRect} */ r) => new DOMRect(r.left + at.left - by.left, r.top + at.top - by.top,
    r.width, r.height);
  if (!rect || !DOMRect) return {};
  return { getBoundingClientRect: () => moved(rect), getClientRects: () => /** @type {any} */ (rects.map(moved)) };
}

// The selection can span several lines. Follow the moving end, including a drag back towards the start.
/** @param {HTMLElement} box @param {DOMRect} rect @param {number} [release] @param {DOMRect[]} [drawn] its lines */
export function selectedLine(box, rect, release, drawn) {
  const seen = drawn?.filter(({ width, height }) => width && height);
  if (seen?.length) {
    const back = /** @type {HTMLTextAreaElement} */ (box).selectionDirection === 'backward';
    if (release === undefined) return seen[back ? 0 : seen.length - 1];
    // The mouse can be let go between two lines, or outside the text.
    const off = (/** @type {DOMRect} */ { top, height }) => Math.abs(top + height / 2 - release);
    return seen.reduce((best, each) => off(each) < off(best) ? each : best);
  }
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

/** Where the words in `el` stand. @param {Element} el @returns {DOMRect[]} */
function wordsIn(el) {
  const doc = el.ownerDocument, texts = doc.createTreeWalker(el, 4), range = doc.createRange();
  /** @type {DOMRect[]} */ const rects = [];
  while (texts.nextNode()) {
    range.selectNodeContents(texts.currentNode);
    rects.push(...range.getClientRects?.() ?? []);
  }
  return rects;
}

/** The room in the margin, clear of every other block, or with `over` only of their words: an address is there for a
 * moment, and a picture under the text can be wider than it.
 * @param {HTMLElement} box @param {number} middle @param {number} height @param {boolean} [over] */
export function beside(box, middle, height, over = false) {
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
    for (const r of over && el.matches('[data-block-id]') ? wordsIn(el) : [el.getBoundingClientRect()]) {
      if (r.right > left && r.top < bottom && r.bottom > top) right = Math.min(right, r.left);
    }
  }
  if (right - left >= 98) return { left, top, room: right - left };
}
