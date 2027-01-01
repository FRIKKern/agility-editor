// With `app-undo` on the element, the app has Undo and Redo: a step here is a question to it, and Agility takes none.
// The app's own call, `undo()` or `redo()`, still takes Agility's step.
import { endText } from '../canvas/end-text.js';
import { endForm } from '../canvas/open-form.js';

export const APP_UNDO = 'app-undo';

/** Asks the app for the step the author pressed for, once the words in an open text or form are in the page, as before
 * Agility's own step. @param {HTMLElement} canvas
 * @param {ReturnType<typeof import('./controller.js').createController>} ctrl @param {'undo' | 'redo'} side
 * @returns {boolean | undefined} whether the press was used. undefined: the app hasn't asked for it */
export function askApp(canvas, ctrl, side) {
  const editor = /** @type {import('./bp-agility.js').BpAgility | null} */ (canvas.parentElement);
  if (!editor?.hasAttribute(APP_UNDO)) return undefined;
  if (ctrl.isReadOnly()) return false;
  const ask = () => {
    if (!endForm(canvas)) return false;
    // A move by key that is still shown goes in first, so that it is the newest step.
    ctrl.dropLift();
    ctrl.endKeys();
    editor.emit('undo-request', { history: side });
    return true;
  };
  const ended = endText(canvas);
  if (ended === null) return true; // all that was changed is taken back already
  if (typeof ended === 'boolean') return ended && ask();
  void ended.then((well) => { if (well) ask(); });
  return true;
}
