// The words a keyboard lift, move or drop says: a polite status after the canvas, there (empty) from the first
// selection sync so screen readers hear its first words, and shown fixed at the bottom of the window while it has
// words, so a sighted keyboard user reads the same wherever the canvas has scrolled (the standalone editor scrolls
// sideways, so a sticky note would only stick inside the editor's own box). It sits over a host's bottom sheet, such
// as the standalone inspector (z-index 1), for as long as it speaks. It empties when the selection changes or the
// section is replaced, or when focus goes on to something outside the canvas. Presses pass through it to what it
// covers, such as the sheet's buttons.
import { VISUALLY_HIDDEN } from '../chrome/visually-hidden.js';

const SHOWN = 'position:fixed;inset-inline:16px;bottom:16px;z-index:3;margin:0 auto;max-inline-size:40rem;'
  + 'padding:calc(var(--agility-unit, 0.25rem)*2) calc(var(--agility-unit, 0.25rem)*3);'
  + 'border:1px solid var(--ui-ring-border);background-color:var(--ui-background);'
  + 'color:var(--ui-foreground);font-size:0.875rem;pointer-events:none';
const EMPTY = `position:absolute;${VISUALLY_HIDDEN}`;

/** @type {WeakMap<HTMLElement, { note: HTMLElement, ids: string }>} */
const notes = new WeakMap();

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-key-note';
    note.setAttribute('role', 'status');
    note.style.cssText = EMPTY;
    entry = { note, ids: '' };
    notes.set(canvas, entry);
    canvas.addEventListener('focusout', (ev) => {
      const next = /** @type {FocusEvent} */ (ev).relatedTarget;
      // A re-render blurs to nowhere; only focus that lands outside the canvas ends what the note says.
      if (next && !canvas.contains(/** @type {Node} */ (next)) && note.textContent) show(note, '');
    });
  }
  if (entry.note.parentNode !== canvas.parentNode) canvas.parentElement?.append(entry.note);
  return entry;
}

/** @param {HTMLElement} note @param {string} text */
function show(note, text) {
  note.textContent = text;
  note.style.cssText = text ? SHOWN : EMPTY;
}

/** Says `text` beside `canvas`, polite and visible. @param {HTMLElement | null} canvas @param {string} text */
export function sayKey(canvas, text) {
  if (canvas?.parentNode) show(noteOf(canvas).note, text);
}

/** Puts the note in place and empties it once the selected ids change. @param {HTMLElement} canvas
 * @param {string[]} selected */
export function syncKeyNote(canvas, selected) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0');
  if (ids !== entry.ids && entry.note.textContent) show(entry.note, '');
  entry.ids = ids;
}
