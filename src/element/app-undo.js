// With `app-undo` on the element, the app has Undo and Redo: a step here is a question to it, and Agility takes none.
// The app's own call, `undo()` or `redo()`, still takes Agility's step.
import { endText } from '../canvas/end-text.js';
import { endForm } from '../canvas/open-form.js';

export const APP_UNDO = 'app-undo';
/** A press that waits for the app's answer to a step, on each canvas: the page it was made on, and whether it was asked
 * for in the end. Later presses on that page come after it, and go with it when that step is refused.
 * @type {WeakMap<HTMLElement, { page: number, over: Promise<boolean> }>} */
const waits = new WeakMap();

/** Asks the app for the step the author pressed for, once the words in an open text or form are in the page, as before
 * Agility's own step. A press that waited is dropped when another page is shown by then: nothing there is touched.
 * @param {HTMLElement} canvas
 * @param {ReturnType<typeof import('./controller.js').createController>} ctrl @param {'undo' | 'redo'} side
 * @param {number} [page] the one the press was made on
 * @returns {boolean | undefined} whether the press was used. undefined: the app hasn't asked for it */
export function askApp(canvas, ctrl, side, page = ctrl.history().page) {
  const editor = /** @type {import('./bp-agility.js').BpAgility | null} */ (canvas.parentElement);
  if (!editor?.hasAttribute(APP_UNDO)) return undefined;
  if (ctrl.isReadOnly()) return false;
  const gone = () => ctrl.history().page !== page;
  if (gone()) return false;
  const before = waits.get(canvas);
  if (before?.page === page) {
    void before.over.then((well) => { if (well) askApp(canvas, ctrl, side, page); });
    return true;
  }
  /** @param {Promise<boolean>} answer @returns {true} */
  const after = (answer) => {
    /** @type {{ page: number, over: Promise<boolean> }} */ const mine = { page, over: answer.finally(() => {
      if (waits.get(canvas) === mine) waits.delete(canvas);
    }).then((well) => well && ask()) };
    waits.set(canvas, mine);
    return true;
  };
  const ask = () => {
    if (gone() || !endForm(canvas)) return false;
    // A move by key that is still shown goes in first, so that it is the newest step.
    ctrl.dropLift();
    ctrl.endKeys();
    // What went in now, or words that were finished before, can still wait for the app's answer.
    if (ctrl.busy()) return after(ctrl.history().request.steps.ended());
    editor.emit('undo-request', { history: side });
    return true;
  };
  const ended = endText(canvas);
  if (ended === null) return true; // all that was changed is taken back already
  return typeof ended === 'boolean' ? ended && ask() : after(ended);
}
