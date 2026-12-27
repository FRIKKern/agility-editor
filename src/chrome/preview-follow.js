// The Terminal preview's box follows the block its frame names. Moved out of preview-dock.js, which mounts it.
import { INDENT } from '../ops/tui-rows.js';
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
  // `step`: the person asked for this block. Only then may the page itself scroll.
  const show = (/** @type {HTMLElement} */ pre, step = true) => {
    if (region.hidden) return;
    // Back to Terminal redraws the selected pane, then scrolls to Show. The later observer
    // must leave that row in view until the reader goes back to the frame.
    const active = region.ownerDocument.activeElement;
    if (region.contains(active) && active?.closest('[data-slot=agility-surface-differences]')) return;
    const actions = bar(), held = actions?.style.position === 'sticky' ? actions.getBoundingClientRect().height : 0;
    const box = region.getBoundingClientRect().top + region.clientTop;
    const from = topRoom(view);
    let top = box + room + held, bottom = box + region.clientHeight - room;
    const editing = pre.dataset.focusLine && pre === active;
    if (editing) {
      // The sheet and the header can move before the dock gets its new height.
      const sheet = region.closest('main')?.querySelector('.inspector[data-line]')?.getBoundingClientRect();
      const clear = Math.min(view.innerHeight, sheet?.height ? sheet.top : Infinity);
      const start = Math.max(top, from + room), end = Math.min(bottom, clear - room);
      if (end > start) { top = start; bottom = end; }
    }
    const pane = paneRect(pre, bottom - top);
    if (!pane) return;
    let by = Math.min(pane.top - top, Math.max(0, pane.bottom - bottom));
    // If the top edge splits the buttons above the phone hint, scroll the last slice away
    // while there is room to keep the whole task in view.
    if (editing && actions) {
      const row = actions.getBoundingClientRect();
      const past = Math.ceil(row.bottom - box);
      if (row.top < box + by && by < past && past <= pane.top - top) by = past;
    }
    if (Math.abs(by) >= 1) region.scrollTop += by;
    // A box that runs past the window (390 px, 200 % text): the page brings the held button whole into it.
    const button = held ? active?.getBoundingClientRect() : undefined;
    const out = !button ? 0 : button.top < from ? button.top - from - room
      : Math.max(0, button.bottom + room - view.innerHeight);
    if (step && out) view.scrollBy({ top: out, behavior: 'instant' });
  };
  // A save can replace the frame's text without changing its block or row. On a phone the switch also
  // grows a new header row and the dock is capped again. Follow only until the reader scrolls away.
  /** @type {HTMLElement | undefined} */ let tracked;
  const refit = () => { if (tracked?.dataset.focusBlock) show(tracked, false); };
  const resized = view.ResizeObserver && new view.ResizeObserver(refit);
  const follow = (/** @type {HTMLElement} */ pre) => {
    const active = region.ownerDocument.activeElement, actions = bar();
    if (!pre.dataset.focusBlock || tracked === pre || (active !== pre && !actions?.contains(active))) return;
    tracked = pre;
    resized?.observe(region);
    resized?.observe(pre);
    if (actions) resized?.observe(actions);
  };
  let pending = 0;
  const release = () => { pending++; tracked = undefined; resized?.disconnect(); };
  region.addEventListener('focusout', release);
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    region.addEventListener(type, release, { capture: true, passive: true });
  }
  new view.MutationObserver((records) => {
    // Only a different block starts following again. The same task can shift rows on every save.
    const pre = records.findLast(({ target, oldValue }) => oldValue != null
      && oldValue !== /** @type {HTMLElement} */ (target).dataset.focusBlock)?.target;
    if (pre) {
      const frame = /** @type {HTMLElement} */ (pre);
      follow(frame);
      show(frame);
    } else if (tracked && records.some(record => record.type === 'childList' && record.target === tracked)) refit();
  }).observe(region, { childList: true,
    attributeFilter: ['data-focus-block'],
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
    follow(pre);
    const request = ++pending;
    view.requestAnimationFrame(() => {
      if (request === pending && pre.ownerDocument.activeElement === pre) show(pre);
    });
  });
}

/** The buttons' row over the frame scrolling under it, on the page's own background. */
const STUCK = { position: 'sticky', top: '0', zIndex: '1', background: 'var(--ui-background)' };
const UNSTUCK = { position: '', top: '', zIndex: '', background: '' };

/**
 * Where the frame's heavy pane is, from its top corner (┏) to its last (┛), cut to the frame's own view: none
 * without one. A range over the text, as the panel draws art into the frame too.
 * @param {HTMLElement} pre @param {number} room @returns {{ top: number, bottom: number } | undefined}
 */
function paneRect(pre, room) {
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
  if (pre.dataset.focusLine) {
    const task = taskRect(pre, Number(pre.dataset.focusLine), range, room);
    if (task) return task;
  }
  let rect = range.getBoundingClientRect();
  if (pre.scrollHeight <= pre.clientHeight) return rect;
  // An earlier picture can push the block out of the frame after revealPane ran for the step.
  const shown = pre.getBoundingClientRect().top + pre.clientTop, limit = shown + pre.clientHeight;
  const dy = Math.min(rect.top - shown, Math.max(0, rect.bottom - limit));
  if (Math.abs(dy) >= 0.5) {
    pre.scrollTop += dy;
    rect = range.getBoundingClientRect();
  }
  return { top: Math.max(rect.top, shown), bottom: Math.min(rect.bottom, limit) };
}

/** The task's ink, excluding the pane's padding. Measure it again after scrolling the frame itself.
 * Art in an earlier pane can split the frame into many text nodes.
 * @param {HTMLElement} pre @param {number} line @param {Range} pane @param {number} room */
function taskRect(pre, line, pane, room) {
  const doc = pre.ownerDocument, walk = doc.createTreeWalker(pre, 4);
  const frame = pre.textContent;
  let at = 0;
  for (let i = 0; i < line; i++) {
    at = frame.indexOf('\n', at) + 1;
    if (!at) return;
  }
  const prefix = '┃ ' + INDENT;
  const row = frame.slice(at).split('\n', 1)[0], border = row.indexOf(prefix);
  if (border < 0) return;
  const marker = border + prefix.length, words = row.slice(marker, row.lastIndexOf('┃')).trimEnd();
  let from = at + marker;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const size = node.nodeValue?.length ?? 0;
    if (from >= size) { from -= size; continue; }
    if (from + words.length > size) return;
    const range = doc.createRange();
    if (!words || !range.getBoundingClientRect) return;
    range.setStart(node, from);
    range.setEnd(node, from + words.length);
    const rect = range.getBoundingClientRect(), box = pre.getBoundingClientRect();
    const top = box.top + pre.clientTop, left = box.left + pre.clientLeft;
    // clientHeight leaves out the horizontal scrollbar that a narrow frame needs.
    const target = () => {
      const block = pane.getBoundingClientRect(), task = range.getBoundingClientRect();
      const height = Math.min(room, pre.clientHeight);
      if (block.bottom - block.top <= height) return block;
      // Start a tall block at its border if that still shows the task.
      return task.bottom - block.top <= height ? { top: block.top, bottom: task.bottom } : task;
    };
    const ink = target();
    const gap = Math.min(8, Math.max(0, pre.clientHeight - (ink.bottom - ink.top)));
    const dy = Math.min(ink.top - top, Math.max(0, ink.bottom + gap - top - pre.clientHeight));
    const dx = Math.min(rect.left - left, Math.max(0, rect.right - left - pre.clientWidth));
    if (Math.abs(dy) >= 0.5) pre.scrollTop += dy;
    if (Math.abs(dx) >= 0.5) pre.scrollLeft += dx;
    return target();
  }
}
