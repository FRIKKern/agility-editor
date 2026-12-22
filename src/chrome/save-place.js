// Where the page says how saving goes: a place of its own under the editor's bar. A press that finishes an open text
// also starts a save. The words used to come in above the bar, so they moved Undo 48 px, or 240 px when a save was
// refused, between the press and the release, and the click landed beside the button.
// "Saving…" and "Saved." take no room at all: they stand in the empty strip between the bar and the first words.
// A longer message, with its buttons, takes room under the bar, so no button in the header or the bar moves. The canvas
// under it does move then, but never under a press: until the pointer is let go the place keeps the height it had.
// index.html and layout.css are at their byte budgets, so the styles are inline, as header-room.js does it.

// It takes back the editor's side padding, so the words start where the header's do, and stays in view while a wide
// canvas scrolls sideways, as the bar does.
const PLACE = 'position:sticky;inset-inline-start:0;z-index:1;display:flex;flex-wrap:wrap;align-items:baseline;'
  + 'margin:calc(var(--pad)*-1) calc(var(--pad)*-1) 0;font-size:0.875rem;line-height:1.5';
// The strip is seven of the editor's units high, whose size follows the window. At 200 % text on a phone the words just
// fit in it.
const SHORT = 'position:absolute;inset:0 auto auto 1rem;height:calc(var(--u)*7);display:flex;align-items:center;'
  + 'font-size:0.8125rem;line-height:1;pointer-events:none';

/** Moves the save status, its buttons and Reset's own line under the editor's bar. @param {HTMLElement} editor
 * @param {(HTMLElement | null | undefined)[]} parts */
export function mountSavePlace(editor, parts) {
  const bar = editor.querySelector?.('[data-slot=agility-bar]'), doc = editor.ownerDocument;
  if (!bar) return;
  const place = doc.createElement('div');
  place.dataset.slot = 'agility-save-place';
  place.style.cssText = PLACE;
  place.append(...parts.filter(Boolean));
  bar.after(place);
  const hold = (/** @type {Event} */ { target }) => {
    if (place.contains(/** @type {Node} */ (target))) return;
    // What comes meanwhile lies over the canvas for as long as the press lasts, and the press goes through it.
    Object.assign(place.style, { height: `${place.getBoundingClientRect().height}px`, pointerEvents: 'none' });
  };
  // After the click, which comes right after the release. A finger's press sends the mouse events after its own, and a
  // press that opens the browser's menu may never tell of its end.
  const free = () => setTimeout(() => Object.assign(place.style, { height: '', pointerEvents: '' }));
  for (const type of ['pointerdown', 'mousedown']) doc.addEventListener(type, hold, true);
  for (const type of ['pointerup', 'pointercancel', 'mouseup', 'contextmenu']) doc.addEventListener(type, free, true);
}

/** Puts the first `length` letters in the strip that takes no room. What stands after them stays below.
 * @param {HTMLElement} region @param {number} length */
export function sayShort(region, length) {
  const words = /** @type {Text | null | undefined} */ (region.firstChild);
  region.style.margin = length && length >= region.textContent.length ? '0' : '';
  if (!length || !words?.splitText) return;
  words.splitText(Math.min(length, words.length));
  const line = region.ownerDocument.createElement('span');
  line.style.cssText = SHORT;
  words.replaceWith(line);
  line.append(words);
}
