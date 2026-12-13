// The open Email or Terminal preview sits right under the header, next to the surface switch that controls it.
// It used to join the details row under the canvas, 1059 to 1408 px below the switch, so an arrow key on the
// switch changed a preview the author couldn't see. Read in order, the page is now: header, switch, preview, canvas.
// The page has one stylesheet, so this sets inline styles, as header-room.js does.

/**
 * The dock keeps the details row's 1rem inset, so a preview is as wide as it was there, and it is the container the
 * wide Email layout asks for (`@container preview` in index.html). With Web chosen, both previews are hidden and the
 * dock has no height: the canvas is the Web preview.
 * @param {HTMLElement} editor the canvas; the dock goes first in its `main`, right after the header
 * @param {Element | null} [inspector] the inspector column beside `main`'s rows from 1660 px; it spans one row more
 */
export function mountPreviewDock(editor, inspector) {
  const doc = editor.ownerDocument;
  const main = editor.closest('main') ?? /** @type {HTMLElement} */ (editor.parentElement);
  const dock = doc.createElement('div');
  dock.dataset.slot = 'agility-preview-dock';
  Object.assign(dock.style, { container: 'preview / inline-size', display: 'flow-root', paddingInline: '1rem' });
  main.prepend(dock);
  const column = /** @type {HTMLElement | null | undefined} */ (inspector);
  if (column?.style) column.style.gridRow = '1 / span 7';
  return dock;
}

/**
 * Gives each preview region in the dock the details row's 1rem above and below, and a height that leaves the canvas
 * room (see `room`). A preview taller than that scrolls inside its own frame. Call after the regions have joined.
 * @param {HTMLElement} dock
 * @param {HTMLElement} editor the editor: its bar and canvas follow the dock
 */
export function fitPreviews(dock, editor) {
  const view = dock.ownerDocument.defaultView;
  if (!view) return;
  const regions = /** @type {HTMLElement[]} */ ([...dock.children]);
  for (const region of regions) moreBelow(region, view);
  const sheet = view.matchMedia?.('(width < 1820px)');
  let last = '';
  const fit = () => {
    const canvas = [...editor.querySelectorAll('[data-slot$=canvas]')].find((node) => node.checkVisibility?.());
    const rem = parseFloat(view.getComputedStyle(dock.ownerDocument.documentElement).fontSize) || 16;
    const below = (canvas ?? editor).getBoundingClientRect().top - dock.getBoundingClientRect().bottom;
    // Under 1820 px a selected block pins the inspector as a sheet over the window's bottom 38 % (index.html). The
    // preview ends above it, selected or not, so nothing in it is ever under the sheet and a selection moves nothing.
    const top = dock.getBoundingClientRect().top + view.scrollY + rem;
    // Less the 1rem under it, where "More below" shows, so that is above the sheet too.
    const clear = sheet?.matches ? Math.floor(view.innerHeight * SHEET_TOP - top - rem) : Infinity;
    const height = `${cap(room(view.innerHeight, below, rem), clear, rem)}px`;
    if (height === last) return;
    last = height;
    for (const region of regions) {
      Object.assign(region.style, { marginBlock: '1rem', maxHeight: height, overflowY: 'auto' });
      region.style.scrollPaddingBlock = RING;
    }
  };
  fit();
  // A later frame, so a resize this causes is never seen by the observer that asked for it.
  let queued = 0;
  const later = () => { queued ||= view.requestAnimationFrame(() => { queued = 0; fit(); }); };
  view.addEventListener('resize', later);
  sheet?.addEventListener?.('change', later);
  // The dock resizes as a preview opens; the editor as its bar wraps or the viewport tools join it.
  if (view.ResizeObserver) {
    const observer = new view.ResizeObserver(later);
    for (const node of [dock, editor]) observer.observe(node);
  }
}

/** Where a pinned inspector sheet starts, as a share of the window's height: it is at most 38dvh tall. It grows
 * taller only when the canvas ends higher up (inspector-sheet-room.js), and the preview is above the canvas. */
export const SHEET_TOP = 0.62;

/**
 * A preview's tallest box: half the window, less what sits between the dock and the canvas (the editor's bar and the
 * gaps around it) and the 1rem under the preview. Scrolled to the preview's top, the window then shows the preview,
 * the bar, and canvas in at least its lower half. Never under 8rem, so a short window still shows the preview's
 * heading and a few lines.
 * @param {number} height the window's @param {number} below dock to canvas @param {number} rem one rem in px
 */
export const room = (height, below, rem) => Math.floor(Math.max(8 * rem, height / 2 - below - rem));

/**
 * The box's height: the room, and above the sheet where there is one. When the header alone ends at or just above
 * the sheet's top (a short window, large text), less than 3rem is left above it, not even the heading and a line:
 * the box then keeps 8rem rather than no cap at all, so it never grows to its whole content.
 * @param {number} room @param {number} clear above the sheet, or Infinity @param {number} rem one rem in px
 */
export const cap = (room, clear, rem) => (clear >= 3 * rem ? Math.min(room, clear) : 8 * rem);

/** Tab brings a control into its box with room for its focus ring: a control BarkUI doesn't style as a button slot
 * (Open at 100%, the width switch, the terminal) draws it outside, a 2px edge past a 2px gap and the halo to 8px. With
 * no room, Tab left the ring 4px under the box's edge. */
const RING = '8px';

export const MORE = 'More below \u2193';

/**
 * Under a preview taller than its box, "More below ↓" until the box is scrolled to its end. It sits in the 1rem under
 * the box (a -1rem top margin), so showing or hiding it moves nothing, covers nothing and is never under the sheet.
 * Screen readers read the whole preview anyway, so it is hidden from them and nothing is announced as it scrolls.
 * @param {HTMLElement} region @param {Window & typeof globalThis} view
 */
function moreBelow(region, view) {
  const more = region.ownerDocument.createElement('p');
  more.dataset.slot = 'agility-preview-more';
  more.setAttribute('aria-hidden', 'true');
  more.textContent = MORE;
  more.style.cssText = 'margin: -1rem 0 0; height: 1rem; overflow: hidden; font-size: 0.8125rem; line-height: 1rem;'
    + ' text-align: end; color: var(--ui-muted-foreground)';
  region.after(more);
  const keep = holdFocus(region);
  const changed = () => { keep(); later(); };
  const resize = view.ResizeObserver && new view.ResizeObserver(changed);
  const update = () => {
    // The box keeps its height once capped, while what is in it grows: a picture loads, a frame redraws.
    for (const node of [region, ...region.children]) resize?.observe(node);
    more.hidden = region.hidden;
    const left = region.scrollHeight - region.clientHeight - region.scrollTop;
    more.style.visibility = left > 1 ? '' : 'hidden';
  };
  let queued = 0;
  const later = () => {
    if (!view.requestAnimationFrame) update();
    else queued ||= view.requestAnimationFrame(() => { queued = 0; update(); });
  };
  region.addEventListener('scroll', later, { passive: true });
  // The region opens and closes, its panel redraws on each save, and fitPreviews sets its height.
  new view.MutationObserver(changed).observe(region, {
    attributes: true, attributeFilter: ['hidden', 'style'], childList: true, subtree: true, characterData: true,
  });
  followBlock(region, view);
  update();
}

/**
 * Content that arrives above the focus (Email's differences fill in when the browser is idle) never carries a focused
 * control out of its preview's box. The browser's scroll anchoring (`overflow-anchor`) can't do this: Chrome doesn't
 * anchor a box scrolled to its top, and it anchors the first thing shown, not the focus. So the control's place in the
 * box is noted on focus and on each scroll. When the box's content changes (`keep`, from its observers, so before the
 * next frame is drawn) and the box hasn't scrolled since, the box scrolls by as much as the control moved. Any scroll
 * (the author's, focus brought into view, the browser's own anchoring) counts as wanted: nothing is undone.
 * @param {HTMLElement} region
 */
function holdFocus(region) {
  const doc = region.ownerDocument;
  /** @type {{ node: Element, at: number, top: number } | undefined} */ let held;
  const at = (/** @type {Element} */ node) => node.getBoundingClientRect().top - region.getBoundingClientRect().top;
  const note = () => {
    const node = doc.activeElement;
    held = node && node !== region && region.contains(node) ? { node, at: at(node), top: region.scrollTop } : undefined;
  };
  region.addEventListener('focusin', note);
  region.addEventListener('focusout', () => { held = undefined; });
  region.addEventListener('scroll', note, { passive: true });
  return () => {
    if (!held || doc.activeElement !== held.node || !held.node.isConnected) return note();
    const moved = held.top === region.scrollTop ? at(held.node) - held.at : 0;
    if (Math.abs(moved) >= 1) region.scrollTop += moved;
    note();
  };
}

/**
 * Stepping through the Terminal preview (Tab, the arrows, Next block) moves its heavy border, and the frame scrolls
 * only itself (`reveal`, tui-preview-panel.js). In a box capped at a few lines, "Block 4 of 4" showed blocks 2-3.
 * So when the frame's block changes, the box scrolls by the least that shows that pane whole, with its ring's room;
 * a pane taller than the box starts at its top. Opening the preview moves nothing. The scroll is instant, as every
 * scroll here is, so there is no motion to reduce. Observed after `holdFocus`, so its anchoring runs first.
 * @param {HTMLElement} region @param {Window & typeof globalThis} view
 */
function followBlock(region, view) {
  new view.MutationObserver((records) => {
    const pre = records.findLast(({ target, oldValue }) => oldValue !== null
      && oldValue !== /** @type {HTMLElement} */ (target).dataset.focusBlock)?.target;
    const pane = pre && !region.hidden && paneRect(/** @type {HTMLElement} */ (pre));
    if (!pane) return;
    const box = region.getBoundingClientRect().top + region.clientTop, room = parseFloat(RING);
    const top = box + room, bottom = box + region.clientHeight - room;
    const by = pane.top < top ? pane.top - top : Math.max(0, Math.min(pane.bottom - bottom, pane.top - top));
    if (Math.abs(by) >= 1) region.scrollTop += by;
  }).observe(region, { attributeFilter: ['data-focus-block'], attributeOldValue: true, subtree: true });
}

/**
 * Where the frame's heavy pane is, from its top corner (┏) to its last (┛), cut to the frame's own view: none
 * without one. A range over the text, as the panel draws art into the frame too.
 * @param {HTMLElement} pre @returns {{ top: number, bottom: number } | undefined}
 */
function paneRect(pre) {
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
