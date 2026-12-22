// A press on the canvas or in the bar isn't moved by what the page says meanwhile. A press that finishes an open text
// also starts a save, and a refusal can need more lines than the bar keeps free (said-place.js). Until the press is
// over the bar keeps the height it had: the words are said and shown at once, over the canvas, and the press goes
// through them. Then they take their room.

/** How long after a release the click can come, in ms: a finger's comes a little later. After a drag none comes. */
const CLICK = 400;

/** @param {Element} editor */
export function stillUnderPress(editor) {
  const bar = /** @type {HTMLElement | null} */ (editor.querySelector?.('[data-slot=agility-bar]') ?? null);
  const said = /** @type {HTMLElement | null} */ (bar?.querySelector('[data-slot=agility-said]') ?? null);
  const doc = editor.ownerDocument, win = doc?.defaultView;
  if (!bar || !said || !win?.getComputedStyle) return;
  /** @type {Set<number>} */ const down = new Set();
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let over;
  const free = () => {
    clearTimeout(over);
    down.clear();
    bar.style.height = said.style.pointerEvents = '';
  };
  const last = (/** @type {number} */ wait) => { clearTimeout(over); over = setTimeout(free, wait); };
  doc.addEventListener('pointerdown', ({ pointerId, target }) => {
    if (said.contains(/** @type {Node} */ (target))) return;
    clearTimeout(over);
    down.add(pointerId);
    bar.style.height = win.getComputedStyle(bar).height;
    said.style.pointerEvents = 'none';
  }, true);
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, (event) => {
    if (down.delete(/** @type {PointerEvent} */ (event).pointerId) && !down.size) last(CLICK);
  }, true);
  doc.addEventListener('click', () => { if (!down.size) last(0); }, true);
  // Then nobody hears of the release: the browser's menu, another window, another tab.
  for (const type of ['contextmenu', 'visibilitychange']) doc.addEventListener(type, free, true);
  win.addEventListener('blur', free);
}
