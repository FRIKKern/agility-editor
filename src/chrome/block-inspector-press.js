// Words in the panel's fields and a press on the canvas. The words go in the page when the author turns to another
// block, and the page is then drawn again. Under a press that takes the pressed block away: the browser sends no
// click, the text the author pressed doesn't open, and no drag begins. So they wait until the press is over, as an open
// form does (../canvas/open-form.js), and go in before the pressed text opens.
import { afterPress } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';

/** The pages where another block was chosen under the press that is ending. @type {WeakSet<Document>} */
const turned = new WeakSet();
/** @param {Document} doc @param {() => void} run */
function waits(doc, run) {
  const canvas = doc.querySelector('[data-slot="agility-canvas"]');
  return !!canvas && afterPress(canvas, run);
}

/** Puts a field in the page, once no press is on the canvas. When the press chose another block, the fields are that
 * block's by then, and their words have gone in already. @param {Document} doc @param {() => void} run */
export function pressOver(doc, run) {
  if (!waits(doc, () => { if (!turned.has(doc)) run(); })) run();
}

/** Shows the chosen block in the panel. While words wait there for the end of a press, it stays with its block.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {() => unknown} unfinished what isn't applied
 * @param {(chosen?: boolean, cancel?: boolean) => boolean} show @returns {typeof show} */
export function followChoice(editor, unfinished, show) {
  const doc = editor.ownerDocument;
  /** Which page is open: another number once it is replaced. The words of the one before don't touch it. */
  const era = () => (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.().epoch;
  let held = false;
  editor.addEventListener('bp-agility:select', () => {
    const page = era();
    held = !!unfinished() && waits(doc, () => {
      held = false;
      turned.add(doc);
      queueMicrotask(() => { turned.delete(doc); });
      show(era() === page);
    });
    if (!held) show(true);
  });
  return (chosen, cancel) => !held && show(chosen, cancel);
}
