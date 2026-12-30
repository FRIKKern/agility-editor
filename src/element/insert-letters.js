// A new text block opens once the app has said yes. Until then the focus is on the button that added it, or on nothing,
// and letters typed there go nowhere (docs/FAULTS.md, row 161). They aren't kept, but the author is told of them.
import { apple } from './edit-hint.js';
import { keySaid, sayKey } from './key-note.js';
import { MODIFIERS } from './key-run.js';

/** What a key would have written, '…' for a letter that is composed, '' for a command or a key with a name.
 * @param {KeyboardEvent} ev */
function letterOf(ev) {
  const third = ev.getModifierState?.('AltGraph');
  if (ev.metaKey || (ev.ctrlKey && !third)) return '';
  if (ev.key === 'Dead' || ev.keyCode === 229) return '…';
  if (MODIFIERS.has(ev.key) || [...ev.key].length !== 1) return '';
  const view = /** @type {Element} */ (ev.target).ownerDocument.defaultView;
  return ev.altKey && !third && !apple(view?.navigator?.platform ?? '') ? '' : ev.key;
}

/** Each step that waits, and its canvas, in all editors of the page, the newest last. The newest one still in the page
 * tells of letters typed with the focus on nothing. */
const waiting = new Map();
const LATER = 'the new block isn’t there yet. Write it again when it is.';

/** Says beside an answer, or once the step is dropped, what the author has to write again. Nothing when `lost` is ''.
 * @param {HTMLElement} canvas @param {string} lost @param {string} [text] */
export function sayNotWritten(canvas, lost, text = lost.trim()) {
  if (lost) sayKey(canvas, text, { short: lost.trim(), lost: true, beside: true, quiet: true });
}

/** Tells of the letters until it is ended, or `result` says that the step is.
 * @param {HTMLElement} canvas @param {HTMLElement} trigger @param {{ readonly epoch: number }} ctrl
 * @param {string | Promise<string>} result
 * @returns {() => string} ends it, and gives what to say of them beside the answer, '' when there were none */
export function tellLetters(canvas, trigger, ctrl, result) {
  const doc = canvas.ownerDocument, { epoch } = ctrl;
  // `heard`: also what another editor told of, so that this one can name the whole word when it goes on here.
  let row = '', heard = '';
  const add = (/** @type {string} */ to, /** @type {string} */ letter) =>
    letter === '…' ? `${to.replace(/…$/, '')}…` : to + letter;
  const end = () => {
    doc.removeEventListener('keydown', hear);
    waiting.delete(hear);
    return row && ` “${row}” was not written. Write it again.`;
  };
  /** @param {KeyboardEvent} ev */
  function hear(ev) {
    if (!canvas.isConnected) return;
    // The author writes somewhere else: what comes after that is another word.
    if (ev.target !== trigger && ev.target !== doc.body) { heard = row; return; }
    if (ev.defaultPrevented) return;
    const letter = letterOf(ev), newest = [...waiting.values()].findLast((each) => each.isConnected) === canvas;
    if (!letter || (letter === ' ' && !heard)) return;
    heard = add(heard, letter);
    // Space before the first letter belongs to the button, or scrolls the page.
    if ((letter === ' ' && !row) || (!newest && ev.target !== trigger)) return;
    row = newest ? heard : add(row, letter);
    const what = `“${row}” was not written`;
    sayKey(canvas, `${what}: ${LATER}`, { short: `${what}.`, lost: true, beside: true });
  }
  waiting.set(hear, canvas);
  doc.addEventListener('keydown', hear);
  Promise.resolve(result).then(() => {
    if (!waiting.has(hear)) return;
    // Dropped, without an answer. In another page nothing is said, unless the bar still says that the block will come.
    const lost = end();
    if (ctrl.epoch === epoch || keySaid(canvas).endsWith(LATER)) sayNotWritten(canvas, lost);
  });
  return end;
}
