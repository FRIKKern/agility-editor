// The chosen block stays in sight: clear of the inspector's sheet, and whole in the window where there is room.

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
const CANVAS = '[data-slot=agility-canvas]';
/** The room kept above a block brought in by its top, for its focus ring. */
const RING = 16;

/**
 * Under 1660 px the inspector is a sheet pinned over the bottom of the canvas while a block is selected (index.html),
 * so a block can end up under it when selected or refocused. This lifts the block clear using its scroll margin.
 * Wider, the inspector is a column beside the canvas, and a block selected or focused outside the window (a new one
 * added at the end, or one reached by the arrows) is brought into it: the editor focuses blocks without scrolling.
 * A pressed pointer may be starting a drag, so the lift waits for the release, and runs as it
 * bubbles out of the window: the editor reads the release as a drop where the pointer is, so a scroll before its own
 * handler would move the block.
 * @param {Document} doc @param {ShellEditor} editor
 */
export function keepSelectedClear(doc, editor, /** @type {HTMLElement} */ aside) {
  const win = doc.defaultView;
  if (!win) return;
  let pressed = false;
  let pending = false;
  // A drag has the panel low, so that the page is in view. It stays so after the drop, until the author does
  // something else than move: a panel that grew at once would push the blocks just moved out of the window.
  const low = (/** @type {boolean} */ on) => {
    Object.assign(aside.style, { position: on ? 'static' : '', maxHeight: '' });
  };
  const other = (/** @type {Event} */ event) => {
    const { key = '', altKey = false } = /** @type {KeyboardEvent} */ (event);
    if (key !== 'Alt' && !(altKey && key.startsWith('Arrow'))) low(false);
  };
  editor.addEventListener('bp-agility:ops', () => { if (pressed) low(true); });
  for (const type of ['pointerdown', 'keydown']) win.addEventListener(type, other, true);
  const reveal = () => {
    pending = false;
    const [id, other] = editor.selected;
    const style = win.getComputedStyle(aside);
    if (!id || other) return;
    const node = /** @type {HTMLElement | undefined} */ ([...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((block) => block instanceof win.HTMLElement && block.dataset.blockId === id));
    if (!node) return;
    const { top, bottom } = node.getBoundingClientRect();
    const sheet = style.position === 'sticky' && style.bottom !== 'auto';
    const end = sheet ? aside.getBoundingClientRect().top : win.innerHeight;
    // A short canvas fits above the sheet as a whole. Aligning the last block alone
    // leaves the bottom gutter and the edge of its selection behind the sheet.
    if (sheet && bottom > end) {
      const canvas = node.closest(CANVAS)?.getBoundingClientRect();
      if (canvas && canvas.height > 0 && Math.ceil(canvas.height) < end) {
        win.scrollBy({ top: Math.ceil(canvas.bottom - end), behavior: 'instant' });
        return;
      }
    }
    // The bar's line of words can stand at the top of the window (said-place.js).
    const from = parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0;
    if (top >= from && bottom <= end) return;
    // A block taller than the room (an image at phone width and 200 % text) shows its top, with room for its ring:
    // its name, words and picture start there. Aligned by its bottom, only an empty box and its handles showed.
    if (bottom - top + RING <= end - from) {
      // The desktop column has no sheet scroll margin. Keep the ring inside the viewport even
      // when scrollIntoView rounds a fractional bottom edge to the nearest CSS pixel.
      const margin = node.style.scrollMarginBlock;
      if (!sheet) node.style.scrollMarginBlock = '4px';
      node.scrollIntoView({ block: 'nearest' });
      if (!sheet) node.style.scrollMarginBlock = margin;
      return;
    }
    const margin = node.style.scrollMarginTop;
    node.style.scrollMarginTop = `${RING}px`;
    node.scrollIntoView({ block: 'start', behavior: 'instant' });
    node.style.scrollMarginTop = margin;
  };
  const release = () => {
    pressed = false;
    if (pending) reveal();
  };
  const queueReveal = () => {
    if (pressed) pending = true;
    else reveal();
  };
  win.addEventListener('pointerdown', () => { pressed = true; }, true);
  win.addEventListener('pointerup', release);
  win.addEventListener('pointercancel', release);
  win.addEventListener('blur', release);
  // A selection made while focus is on a control outside the canvas and the inspector (the bar's Undo bringing a
  // deleted block back) leaves the page put: the pressed control stays in the window, and focus moving to the block
  // brings it in (below).
  editor.addEventListener('bp-agility:select', () => {
    const at = doc.activeElement;
    if (!at || at === doc.body || at === editor || at.closest(CANVAS) || aside.contains(at)) queueReveal();
  });
  editor.addEventListener('focusin', (event) => {
    if (event.target instanceof win.Element && event.target.closest(CANVAS)) queueReveal();
  });
  // Restoring the controls after a write can move the paragraph below the fold again.
  return () => {
    const focus = doc.activeElement;
    if (focus?.matches('[data-slot=agility-block]') && editor.contains(focus)) queueReveal();
  };
}
