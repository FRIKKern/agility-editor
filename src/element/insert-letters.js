// A new text block opens once the app has said yes. Until then the focus is on the button that added it, or on nothing,
// and letters typed there go nowhere (docs/FAULTS.md, row 161). They aren't kept, but the author is told of them.
import { apple } from './edit-hint.js';
import { sayKey } from './key-note.js';
import { MODIFIERS } from './key-run.js';

/** What a key would have written, '…' for a letter that is composed, '' for a command or a key with a name.
 * @param {KeyboardEvent} ev */
function letterOf(ev) {
  const third = ev.getModifierState?.('AltGraph');
  if (ev.key === 'Dead' || ev.keyCode === 229) return '…';
  if (MODIFIERS.has(ev.key) || [...ev.key].length !== 1 || ev.metaKey || (ev.ctrlKey && !third)) return '';
  const view = /** @type {Element} */ (ev.target).ownerDocument.defaultView;
  return ev.altKey && !third && !apple(view?.navigator?.platform ?? '') ? '' : ev.key;
}

/** Tells of the letters until the app has answered, or the step is dropped.
 * @param {HTMLElement} canvas @param {{ readonly epoch: number }} ctrl @param {HTMLElement} trigger
 * @returns {() => string} ends it, and gives what to say of them beside the answer, '' when there were none */
export function tellLetters(canvas, ctrl, trigger) {
  const doc = canvas.ownerDocument, { epoch } = ctrl;
  let row = '';
  const end = () => {
    doc.removeEventListener('keydown', hear);
    return row && ` “${row}” was not written. Write it again.`;
  };
  /** @param {KeyboardEvent} ev */
  function hear(ev) {
    if (ctrl.epoch !== epoch || !canvas.isConnected) { end(); return; }
    if (ev.defaultPrevented || (ev.target !== trigger && ev.target !== doc.body)) return;
    const letter = letterOf(ev);
    // Space before the first letter belongs to the button, or scrolls the page.
    if (!letter || (letter === ' ' && !row)) return;
    row = letter === '…' ? `${row.replace(/…$/, '')}…` : row + letter;
    const what = `“${row}” was not written`;
    sayKey(canvas, `${what}: the new block isn’t there yet. Write it again when it is.`,
      { short: `${what}.`, lost: true, beside: true });
  }
  doc.addEventListener('keydown', hear);
  return end;
}
