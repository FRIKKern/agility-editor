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
  const settle = holdFocus(dock, view);
  for (const region of regions) moreBelow(region, view, settle);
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

export const MORE = 'More below \u2193';

/**
 * Under a preview taller than its box, "More below ↓" until the box is scrolled to its end. It sits in the 1rem under
 * the box (a -1rem top margin), so showing or hiding it moves nothing, covers nothing and is never under the sheet.
 * Screen readers read the whole preview anyway, so it is hidden from them and nothing is announced as it scrolls.
 * @param {HTMLElement} region @param {Window & typeof globalThis} view
 * @param {(() => void) & { hold: () => void }} settle keeps the focus in sight after a change (holdFocus)
 */
function moreBelow(region, view, settle) {
  const more = region.ownerDocument.createElement('p');
  more.dataset.slot = 'agility-preview-more';
  more.setAttribute('aria-hidden', 'true');
  more.textContent = MORE;
  more.style.cssText = 'margin: -1rem 0 0; height: 1rem; overflow: hidden; font-size: 0.8125rem; line-height: 1rem;'
    + ' text-align: end; color: var(--ui-muted-foreground)';
  region.after(more);
  // Its content changed: the focus may have moved. A scroll in the box is the author's own and moves nothing.
  let changed = false;
  const grew = () => { settle.hold(); changed = true; later(); };
  const resize = view.ResizeObserver && new view.ResizeObserver(grew);
  const update = () => {
    // The box keeps its height once capped, while what is in it grows: a picture loads, a frame redraws.
    for (const node of [region, ...region.children]) resize?.observe(node);
    more.hidden = region.hidden;
    const left = region.scrollHeight - region.clientHeight - region.scrollTop;
    more.style.visibility = left > 1 ? '' : 'hidden';
    if (changed) settle();
    changed = false;
  };
  let queued = 0;
  const later = () => {
    if (!view.requestAnimationFrame) update();
    else queued ||= view.requestAnimationFrame(() => { queued = 0; update(); });
  };
  region.addEventListener('scroll', later, { passive: true });
  // The region opens and closes, its panel redraws on each save, and fitPreviews sets its height.
  new view.MutationObserver(grew).observe(region, {
    attributes: true, attributeFilter: ['hidden', 'style'], childList: true, subtree: true, characterData: true,
  });
  update();
}

/**
 * Content that arrives after the focus (Email's differences fill in when the browser is idle) never carries the
 * focused control away. Noted on focus and on every scroll, the author's own included: inside a preview, the control's
 * place in its box; below the dock, the dock's height. After a preview's content changes, the box scrolls back by as
 * much as the control moved in it, or the page by as much as the dock grew. Nothing else that moves the control
 * (a block moved by key, a window that changed size) is undone here.
 * @param {HTMLElement} dock @param {Window & typeof globalThis} view
 */
function holdFocus(dock, view) {
  const doc = dock.ownerDocument;
  const boxOf = (/** @type {Element} */ node) => [...dock.children].find((box) => box !== node && box.contains(node));
  const read = (/** @type {Element} */ node) => {
    const box = boxOf(node);
    return { box, at: box ? node.getBoundingClientRect().top - box.getBoundingClientRect().top
      : dock.getBoundingClientRect().height, size: `${view.innerWidth}x${view.innerHeight}` };
  };
  /** @type {{ node: Element, box?: Element, at: number, size: string } | undefined} */ let held;
  const note = () => {
    const node = doc.activeElement;
    held = node && node !== doc.body ? { node, ...read(node) } : undefined;
  };
  doc.addEventListener('focusin', note);
  // Capture: a scroll inside a preview's box doesn't bubble. From a change until it is settled, a scroll is the
  // change's own (scroll events run before the frame that settles it), so the place noted before it stands.
  let pending = false;
  doc.addEventListener('scroll', () => { if (!pending) note(); }, { capture: true, passive: true });
  const settle = () => {
    pending = false;
    const node = doc.activeElement;
    const now = node && held?.node === node ? read(node) : undefined;
    const moved = now && now.box === held?.box && now.size === held?.size ? now.at - held.at : 0;
    if (node && Math.abs(moved) >= 1) {
      if (now?.box) now.box.scrollTop += moved;
      else if (dock.compareDocumentPosition(node) & 4) view.scrollBy({ top: moved, behavior: 'instant' });
    }
    note();
  };
  return Object.assign(settle, { hold: () => { pending = true; } });
}
