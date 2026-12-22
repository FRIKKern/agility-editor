// Where the page says how saving goes: a place of its own under the editor's bar. A press that finishes an open text
// also starts a save. The words used to come in above the bar, so they moved Undo 48 px, or 240 px when a save was
// refused, between the press and the release, and the click landed beside the button.
// The place lies over the empty strip between the bar and the first words of the page. A line that fits in the strip,
// "Saving…" or "Saved.", moves nothing. What doesn't fit makes the place higher, so no button in the header or the bar
// moves. The canvas under it does move then, but never under a press: until that is over, the place keeps its height.
// index.html and layout.css are at their byte budgets, so the styles are inline, as header-room.js does it.

/** Seven of the editor's units, whose size follows the window. */
const STRIP = 'calc(var(--u)*7)';
// It takes back the editor's side padding, so the words start where the header's do, and stays in view while a wide
// canvas scrolls sideways, as the bar does. At 200 % text on a phone one line is just as high as the strip.
const PLACE = `position:sticky;inset-inline-start:0;z-index:1;display:flex;flex-wrap:wrap;align-items:baseline;
  align-content:safe center;box-sizing:border-box;min-block-size:${STRIP};pointer-events:none;overflow-wrap:anywhere;
  margin:calc(var(--pad)*-1) calc(var(--pad)*-1) calc(${STRIP}*-1);font-size:0.875rem;line-height:min(1.5em, ${STRIP})`;
/** How long after a release the click can come, in ms: a finger's comes a little later. After a drag none comes. */
const CLICK = 400;

/** Moves the save status, its buttons and Reset's own line under the editor's bar. @param {HTMLElement} editor
 * @param {(HTMLElement | null | undefined)[]} parts */
export function mountSavePlace(editor, parts) {
  const bar = editor.querySelector?.('[data-slot=agility-bar]'), doc = editor.ownerDocument;
  if (!bar) return;
  // Presses beside the words go through to the canvas.
  const place = doc.createElement('div'), said = doc.createElement('div');
  place.dataset.slot = 'agility-save-place';
  place.style.cssText = PLACE;
  said.style.cssText = 'display:contents;pointer-events:auto';
  said.append(...parts.filter(Boolean));
  // Clear of the canvas, which begins inside the strip.
  for (const button of said.querySelectorAll('ui-button button')) {
    /** @type {HTMLElement} */ (button).style.marginBlockEnd = '1.75rem';
  }
  place.append(said);
  bar.after(place);

  /** @type {Set<number>} */ const down = new Set();
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let over;
  const free = () => {
    clearTimeout(over);
    down.clear();
    place.style.height = '';
    said.style.pointerEvents = 'auto';
  };
  const last = (/** @type {number} */ wait) => { clearTimeout(over); over = setTimeout(free, wait); };
  doc.addEventListener('pointerdown', ({ pointerId, target }) => {
    if (place.contains(/** @type {Node} */ (target))) return;
    clearTimeout(over);
    down.add(pointerId);
    // What comes meanwhile lies over the canvas until the press is over, and the press goes through it.
    place.style.height = `${place.getBoundingClientRect().height}px`;
    said.style.pointerEvents = 'none';
  }, true);
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, (event) => {
    if (down.delete(/** @type {PointerEvent} */ (event).pointerId) && !down.size) last(CLICK);
  }, true);
  doc.addEventListener('click', () => { if (!down.size) last(0); }, true);
  // Then nobody hears of the release: the browser's menu, another window, another tab.
  for (const type of ['contextmenu', 'visibilitychange']) doc.addEventListener(type, free, true);
  doc.defaultView.addEventListener('blur', free);
}
