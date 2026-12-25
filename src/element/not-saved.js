// An app said no to the words of an open text. They stand in its box only, and the bar says so for as long as it is
// true, wherever the author has gone since. If the box goes with them, it says which words are lost.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { NEVER, NO } from '../canvas/refused-text.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { keySaid, sayKey, sayLost } from './key-note.js';

/** @typedef {import('../canvas/text-edit.js').TextEdit} TextEdit */
/** What is said on each canvas, of each such text: all the words, and few. The last is the newest.
 * @type {WeakMap<HTMLElement, { line: HTMLElement, left: Map<TextEdit, string[]> }>} */
const all = new WeakMap();

/** @param {HTMLElement} canvas */
function lineOf(canvas) {
  const found = all.get(canvas);
  if (found) return found;
  const line = canvas.ownerDocument.createElement('p'), left = new Map();
  Object.assign(line.dataset, { slot: 'agility-not-saved', quiet: '' }); // the canvas alert has read it out
  line.style.margin = '0';
  putSaid(canvas.parentElement, [line], 'unsaved', { fits: true, empty() { left.clear(); sayIn(line, ''); } });
  all.set(canvas, { line, left });
  return { line, left };
}

/** @param {HTMLElement} canvas @param {TextEdit} edit */
export function tellsNotSaved(canvas, edit) {
  const show = () => {
    const { line, left } = lineOf(canvas), [text, short] = [...left.values()].at(-1) ?? [''];
    if (line.textContent !== text) sayIn(line, text, { short });
  };
  edit.unsaved = (why, words, how) => {
    if (why !== NO && why !== NEVER) return;
    // Quotes of its own would keep the name from being cut to the room there is (../chrome/said-fit.js).
    const name = edit.label.replace(/\s+/g, ' ').replace(/“/g, '‘').replace(/”/g, '’');
    const what = `“${name}” not saved${why === NEVER ? `: ${why}` : ''}. `;
    const next = how.replace(/^(Press \w+) /, '$1 in the text '), { left } = lineOf(canvas);
    const text = `${what}${words ? 'The words stay in the box. ' : ''}${next}`;
    if (left.get(edit)?.[0] !== text) left.delete(edit); // said again, it is no newer
    left.set(edit, [text, what + next]);
    // That a key saves the text is not so.
    const at = deepActiveElement(canvas), hint = at?.getAttribute('aria-description');
    if (hint && hint === keySaid(canvas) && edit.current()?.contains(at)) sayKey(canvas, '');
    show();
  };
  edit.shut = (lost) => {
    if (all.get(canvas)?.left.delete(edit)) show();
    if (lost) sayLost(canvas, `Not saved: “${lost}”. The text it was in is gone.`, { short: `Not saved: “${lost}”.` });
  };
}
