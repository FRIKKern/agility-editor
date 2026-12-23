// Why a text on the canvas wasn't taken, and what to do: in the bar's own place for words (../chrome/said-place.js),
// after a save that failed and before every answer. It stands until the text is saved, given up or, where it was
// empty, written in. Where several texts wait, the newest speaks. The one before comes back after it, and isn't read
// a second time.
import { putSaid, saidPlace, sayIn } from '../chrome/said-place.js';
import { sayKey } from './key-note.js';
import { recover } from './recovered-text.js';

export { sayKey };

/** @typedef {import('../chrome/said-fit.js').Fewer} Fewer */
/** @type {WeakMap<HTMLElement, { note: HTMLElement, waits: Map<object, { text: string, how?: Fewer }> }>} */
const notes = new WeakMap();
let ids = 0;

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-not-taken';
    note.id = `agility-not-taken-${++ids}`;
    note.setAttribute('role', 'status');
    note.style.cssText = 'margin:0';
    entry = { note, waits: new Map() };
    notes.set(canvas, entry);
  }
  const { note, waits } = entry, editor = canvas.parentElement;
  if (editor && !(saidPlace(editor) ?? editor).contains(note)) {
    const empty = () => { waits.clear(); sayIn(note, ''); };
    if (!putSaid(editor, [note], 'fault', { fits: true, empty })) editor.append(note);
  }
  return entry;
}

/** A text whose box is gone. Its words are the author's, and stay where they can be fetched. One without words was to
 * be deleted, and nothing is lost. @param {HTMLElement} canvas @param {string} name @param {string} why
 * @param {string} text */
export function lose(canvas, name, why, text) {
  if (text) recover(canvas, { name, why, text });
  else sayKey(canvas, `${name} not deleted: ${why}.`, { short: `Not deleted: ${why}.` });
}

/** What one open text on `canvas` says of itself, '' once there is nothing to mend. It returns the id of what holds
 * the words.
 * @param {HTMLElement} canvas @returns {(text: string, how?: Fewer) => string} */
export function notTaken(canvas) {
  const own = {};
  return (text, how) => {
    if (!text && !notes.get(canvas)?.waits.has(own)) return '';
    const { note, waits } = noteOf(canvas), was = [...waits.values()].at(-1);
    waits.delete(own);
    if (text) waits.set(own, { text, how });
    const now = [...waits.values()].at(-1);
    if (now === was) return note.id;
    note.toggleAttribute('data-quiet', !text);
    sayIn(note, now?.text ?? '', now?.how);
    return note.id;
  };
}
