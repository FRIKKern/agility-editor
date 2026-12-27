// The Terminal preview's box follows the block its frame names. Moved out of preview-dock.js, which mounts it.
import { topRoom } from './calm-bar.js';

/**
 * Stepping through the Terminal preview (the arrows, Next block) moves its heavy border, and the frame scrolls
 * only itself (`revealPane`, tui-reveal.js). In a box capped at a few lines, "Block 4 of 4" showed blocks 2-3.
 * So when the frame's block changes, the box scrolls by the least that shows that pane whole, with its ring's room;
 * a pane taller than the box starts at its top. Opening the preview moves nothing. The scroll is instant, as every
 * scroll here is, so there is no motion to reduce. Observed after `holdFocus`, so its anchoring runs first.
 * Next block carried its own focused button out of the box (scout 22): the buttons sit above the whole frame, so the
 * box couldn't show both a pane far down and them. While Previous or Next block has focus, their row sticks to the
 * box's top and the pane comes in under it; a pane taller than what is left starts at its top, right under the row.
 * The control always wins, so the next Enter presses a button the author can see, and the page scrolls by the least
 * that keeps it whole in the window too. Focus into the frame (Tab, Shift+Tab, a click) found the browser's own
 * scroll showing the frame's nearer end, not the block it names: a frame later, the box shows that block as a step
 * would.
 * @param {HTMLElement} region @param {Window & typeof globalThis} view @param {number} room the ring's, in px
 */
export function followBlock(region, view, room) {
  const bar = () => /** @type {HTMLElement | null} */ (region.querySelector('[data-slot=agility-tui-focus-actions]'));
  const show = (/** @type {HTMLElement} */ pre) => {
    const pane = !region.hidden && paneRect(pre);
    if (!pane) return;
    const actions = bar(), held = actions?.style.position === 'sticky' ? actions.getBoundingClientRect().height : 0;
    const box = region.getBoundingClientRect().top + region.clientTop;
    const top = box + room + held, bottom = box + region.clientHeight - room;
    const by = pane.top < top ? pane.top - top : Math.max(0, Math.min(pane.bottom - bottom, pane.top - top));
    if (Math.abs(by) >= 1) region.scrollTop += by;
    // A box that runs past the window (390 px, 200 % text): the page brings the held button whole into it.
    const button = held ? region.ownerDocument.activeElement?.getBoundingClientRect() : undefined;
    const from = topRoom(view);
    const out = !button ? 0 : button.top < from ? button.top - from - room
      : Math.max(0, button.bottom + room - view.innerHeight);
    if (out) view.scrollBy({ top: out, behavior: 'instant' });
  };
  new view.MutationObserver((records) => {
    const pre = records.findLast(({ target, oldValue, attributeName }) => oldValue !== null
      && oldValue !== /** @type {HTMLElement} */ (target).getAttribute(attributeName))?.target;
    if (pre) show(/** @type {HTMLElement} */ (pre));
  }).observe(region, { attributeFilter: ['data-focus-block', 'data-focus-line', 'data-focus-band'],
    attributeOldValue: true, subtree: true });
  const pin = (/** @type {FocusEvent} */ event) => {
    const actions = bar(), to = event.type === 'focusin' ? event.target : event.relatedTarget;
    if (actions) Object.assign(actions.style, actions.contains(/** @type {Node | null} */ (to)) ? STUCK : UNSTUCK);
  };
  region.addEventListener('focusout', pin);
  region.addEventListener('focusin', (event) => {
    pin(event);
    const pre = /** @type {HTMLElement} */ (event.target), from = /** @type {Node | null} */ (event.relatedTarget);
    if (!pre.dataset?.focusBlock || pre.contains(from)) return;
    view.requestAnimationFrame(() => { if (pre.ownerDocument.activeElement === pre) show(pre); });
  });
}

/** The buttons' row over the frame scrolling under it, on the page's own background. */
const STUCK = { position: 'sticky', top: '0', zIndex: '1', background: 'var(--ui-background)' };
const UNSTUCK = { position: '', top: '', zIndex: '', background: '' };

/**
 * Where the frame's heavy pane is, from its top corner (┏) to its last (┛), cut to the frame's own view: none
 * without one. A range over the text, as the panel draws art into the frame too.
 * @param {HTMLElement} pre @returns {{ top: number, bottom: number } | undefined}
 */
function paneRect(pre) {
  if (pre.dataset.focusLine) {
    const height = pre.scrollHeight / pre.textContent.split('\n').length;
    const first = pre.getBoundingClientRect().top + pre.clientTop - pre.scrollTop;
    const top = first + Number(pre.dataset.focusLine) * height;
    return { top, bottom: top + height };
  }
  const doc = pre.ownerDocument, range = doc.createRange(), walk = doc.createTreeWalker(pre, 4);
  let start = false, end = false;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.nodeValue ?? '', at = start ? -1 : text.indexOf('\u250f'), last = text.lastIndexOf('\u251b');
    if (at >= 0) range.setStart(node, at);
    start ||= at >= 0;
    if (start && last >= 0) range.setEnd(node, last + 1);
    end ||= start && last >= 0;
  }
  if (!end || !range.getBoundingClientRect) return undefined;
  const { top, bottom } = range.getBoundingClientRect();
  if (pre.scrollHeight <= pre.clientHeight) return { top, bottom };
  const shown = pre.getBoundingClientRect().top + pre.clientTop;
  return { top: Math.max(top, shown), bottom: Math.min(bottom, shown + pre.clientHeight) };
}
