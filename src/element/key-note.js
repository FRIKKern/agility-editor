// The words a keyboard lift, move or drop says, and how an open text ends: a polite status in the bar's own place for
// words (../chrome/said-place.js), there, empty, from the first selection sync, so screen readers hear its first words.
// It empties when the selection changes or the section is replaced, or when focus goes on to something outside the
// canvas.
import { stopMark } from '../canvas/chosen-frame.js';
import { followButton } from '../chrome/phone-offer.js';
import { emptySaid, putSaid, saidPlace, sayIn, stopSaid } from '../chrome/said-place.js';

/** `way`: the button beside the words, when they are about the phone page's own order.
 * @typedef {{ note: HTMLElement, way?: HTMLElement, ids: string, section?: object | null, frame?: string }} Entry */
/** @type {WeakMap<HTMLElement, Entry>} */
const notes = new WeakMap();

/** @param {{ note: HTMLElement, way?: HTMLElement }} entry */
function empty({ note, way }) {
  if (way) way.hidden = true;
  sayIn(note, '');
}

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-key-note';
    note.setAttribute('role', 'status');
    note.style.cssText = 'margin:0';
    entry = { note, ids: '' };
    notes.set(canvas, entry);
    canvas.addEventListener('focusout', (ev) => {
      const next = /** @type {FocusEvent} */ (ev).relatedTarget;
      // A re-render blurs to nowhere; only focus that lands outside the canvas ends what the note says.
      // The button beside it is a part of it.
      if (next && !canvas.contains(/** @type {Node} */ (next)) && next !== entry.way && note.textContent
        && !entry.way?.contains(/** @type {Node} */ (next))) empty(entry);
    });
  }
  const { note } = entry, editor = canvas.parentElement;
  if (editor && !(saidPlace(editor) ?? editor).contains(note)) {
    const bar = editor.querySelector('[data-slot="agility-bar"]'), at = entry;
    if (bar && !entry.way) {
      entry.way = followButton(note.ownerDocument, bar, true).host;
      entry.way.hidden = true;
      entry.way.setAttribute('data-beside', '');
    }
    if (!putSaid(editor, entry.way ? [note, entry.way] : [note], 'answer', { fits: true, empty: () => empty(at) }))
      editor.append(note);
  }
  return entry;
}

/** Says `text` in the bar, polite and visible. Advice that holds only for one layout comes with the `section` it was
 * worked out from. @param {HTMLElement | null} canvas @param {string} text
 * @param {import('../chrome/said-fit.js').Fewer & { section?: object | null, follow?: boolean }} [how] `follow`: they
 * are about a phone page that doesn't follow, and the way back stands beside them */
export function sayKey(canvas, text, { section = null, follow = false, ...fewer } = {}) {
  if (!canvas?.parentNode) return;
  const entry = Object.assign(noteOf(canvas), { section, frame: canvas.dataset.frame });
  if (entry.way) entry.way.hidden = !follow;
  sayIn(entry.note, text, fewer);
}

/** Puts the note in place and empties it once the selected ids change, or the layout that a note was written for.
 * @param {HTMLElement} canvas @param {string[]} selected @param {object | null} [section] the one shown now */
export function syncKeyNote(canvas, selected, section = null) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0');
  const moved = entry.section && (section !== entry.section || canvas.dataset.frame !== entry.frame);
  if (entry.note.textContent && (ids !== entry.ids || moved)) empty(entry);
  entry.ids = ids;
}

/** Puts another section in. What was said of the page before goes, also where nothing is selected in either.
 * @param {HTMLElement | null} canvas @param {{ epoch: number, setSection(section: any): void }} ctrl
 * @param {object | null} section */
export function replacePage(canvas, ctrl, section) {
  const was = ctrl.epoch;
  ctrl.setSection(section);
  if (canvas && ctrl.epoch !== was) emptySaid(canvas.parentElement);
}

/** What an open text on each canvas follows the page with. @type {WeakMap<HTMLElement, () => void>} */
const following = new WeakMap();
/** `stop` runs when the editor is taken down with the text still open: it gets no blur then.
 * @param {HTMLElement} canvas @param {() => void} stop */
export const stopWith = (canvas, stop) => { following.set(canvas, stop); };

/** The editor is taken down: nothing of it looks at the page any more. @param {HTMLElement | null} canvas */
export function stopLooking(canvas) {
  if (canvas) following.get(canvas)?.();
  if (canvas) stopMark(canvas);
  if (canvas) stopSaid(canvas.parentElement);
}
