import { pinnedRoom } from './pinned-tools.js';

// Width floats over the canvas on phones. A short page may end well above the inspector, so scrolling
// the bar away also scrolls the article away. Use the spare space above the sheet to separate them.
/** @param {Document} doc @param {HTMLElement} bar @param {HTMLElement} tools @param {boolean} over
 * @param {() => void} pin @param {() => DOMRect} box */
export function revealWidth(doc, bar, tools, over, pin, box) {
  const view = doc.defaultView;
  const header = bar.style.display === 'contents' ? bar.parentElement ?? bar : bar;
  const picked = over && doc.querySelector('[data-slot=agility-block][aria-selected=true]');
  const margin = picked && view ? parseFloat(view.getComputedStyle(picked).scrollMarginBottom) || 0 : 0;
  const end = (view?.innerHeight ?? 0) - margin;
  const canvas = picked && picked.closest('[data-slot=agility-canvas]');
  const spare = canvas ? end - canvas.getBoundingClientRect().height : 0;
  header.style.marginBlockEnd = spare > 0 ? Math.min(tools.offsetHeight, spare) + 'px' : '';
  pin();
  if (!over || !view) return;

  const past = Math.min(tools.getBoundingClientRect().bottom - view.innerHeight, box().bottom);
  if (past > 0) { view.scrollBy(0, past); pin(); }
  if (!picked) return;
  const { top, bottom } = picked.getBoundingClientRect();
  const start = tools.getBoundingClientRect().bottom;
  // As the bar scrolls away, the tools rise to the top of the window, or to the pinned tools there.
  const shift = bottom > end ? Math.min(bottom - end, top - pinnedRoom(doc) - tools.offsetHeight)
    : Math.min(top - start, 0);
  if (shift) view.scrollBy(0, shift);
}
