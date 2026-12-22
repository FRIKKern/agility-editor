// The words a keyboard lift, move or drop says, and how an open text ends: a polite status in the bar's own place for
// words (../chrome/said-place.js), there, empty, from the first selection sync, so screen readers hear its first words.
// It empties when the selection changes or the section is replaced, or when focus goes on to something outside the
// canvas.
import { saidPlace, writeLine } from '../chrome/said-place.js';

/** @type {WeakMap<HTMLElement, { note: HTMLElement, ids: string, section?: object | null, frame?: string,
 *   fewer?: import('../chrome/said-place.js').Fewer }>} */
const notes = new WeakMap();

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-key-note';
    note.setAttribute('role', 'status');
    note.style.cssText = 'margin:0';
    /** @type {NonNullable<ReturnType<typeof notes.get>>} */ const made = { note, ids: '' };
    entry = made;
    notes.set(canvas, entry);
    // Another width has other room. The words are the same, so a screen reader need not hear them again.
    canvas.ownerDocument.defaultView?.addEventListener?.('resize', () => {
      if (note.textContent) writeLine(note, note.textContent, made.fewer);
    });
    canvas.addEventListener('focusout', (ev) => {
      const next = /** @type {FocusEvent} */ (ev).relatedTarget;
      // A re-render blurs to nowhere; only focus that lands outside the canvas ends what the note says.
      if (next && !canvas.contains(/** @type {Node} */ (next)) && note.textContent) writeLine(note, '');
    });
  }
  const place = saidPlace(canvas.parentElement) ?? canvas.parentElement;
  if (entry.note.parentNode !== place) place?.append(entry.note);
  return entry;
}

/** Says `text` in the bar, polite and visible. Advice that holds only for one layout comes with the `section` it was
 * worked out from. @param {HTMLElement | null} canvas @param {string} text
 * @param {import('../chrome/said-place.js').Fewer & { section?: object | null }} [how] */
export function sayKey(canvas, text, { section = null, ...fewer } = {}) {
  if (!canvas?.parentNode) return;
  const entry = Object.assign(noteOf(canvas), { section, frame: canvas.dataset.frame, fewer });
  writeLine(entry.note, text, fewer);
}

/** Puts the note in place and empties it once the selected ids change, or the layout that a note was written for.
 * @param {HTMLElement} canvas @param {string[]} selected @param {object | null} [section] the one shown now */
export function syncKeyNote(canvas, selected, section = null) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0');
  const moved = entry.section && (section !== entry.section || canvas.dataset.frame !== entry.frame);
  if (entry.note.textContent && (ids !== entry.ids || moved)) writeLine(entry.note, '');
  entry.ids = ids;
}
