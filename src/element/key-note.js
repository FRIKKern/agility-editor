// The words a keyboard lift, move or drop says, and how an open text ends: a polite status with a place of its own,
// between the bar and the canvas. It is there, empty, from the first selection sync, so screen readers hear its first
// words and nothing moves when it speaks. It lies over no words and no controls. It empties when the selection
// changes or the section is replaced, or when focus goes on to something outside the canvas.

/** @type {WeakMap<HTMLElement, { note: HTMLElement, ids: string, section?: object | null, frame?: string }>} */
const notes = new WeakMap();

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-key-note';
    note.setAttribute('role', 'status');
    entry = { note, ids: '' };
    notes.set(canvas, entry);
    canvas.addEventListener('focusout', (ev) => {
      const next = /** @type {FocusEvent} */ (ev).relatedTarget;
      // A re-render blurs to nowhere; only focus that lands outside the canvas ends what the note says.
      if (next && !canvas.contains(/** @type {Node} */ (next)) && note.textContent) note.textContent = '';
    });
  }
  if (entry.note.parentNode !== canvas.parentNode) {
    if (canvas.before) canvas.before(entry.note);
    else canvas.parentElement?.append(entry.note);
  }
  return entry;
}

/** Says `text` beside `canvas`, polite and visible. Advice that holds only for one layout comes with the `section` it
 * was worked out from. @param {HTMLElement | null} canvas @param {string} text @param {boolean} [_quiet] */
export function sayKey(canvas, text, _quiet = false, /** @type {object | null} */ section = null) {
  if (!canvas?.parentNode) return;
  Object.assign(noteOf(canvas), { section, frame: canvas.dataset.frame }).note.textContent = text;
}

/** Puts the note in place and empties it once the selected ids change, or the layout that a note was written for.
 * @param {HTMLElement} canvas @param {string[]} selected @param {object | null} [section] the one shown now */
export function syncKeyNote(canvas, selected, section = null) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0');
  const moved = entry.section && (section !== entry.section || canvas.dataset.frame !== entry.frame);
  if (entry.note.textContent && (ids !== entry.ids || moved)) entry.note.textContent = '';
  entry.ids = ids;
}
