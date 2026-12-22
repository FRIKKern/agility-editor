// While a step waits for its answer the author writes on where they are, and no other text opens (docs/TEXT-OWNER.md).
// A press on one isn't lost: it is carried out after the answer, if nothing else is chosen by then.
import { deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { lettersFirst } from '../canvas/text-wait.js';
import { sayKey } from './key-note.js';

/** @param {HTMLElement} canvas @param {import('./canvas-writing.js').Controller} ctrl
 * @param {(node: HTMLElement, key: string) => void} open */
export function pressedText(canvas, ctrl, open) {
  /** @type {{ id: string, key: string, epoch: number } | null} */ let pressed = null;
  const carryOut = () => {
    if (!pressed || ctrl.busy()) return;
    const { id, key, epoch } = pressed;
    pressed = null;
    const node = epoch === ctrl.epoch ? selectionFocusTarget(canvas, id, null) : null;
    if (node && ctrl.selected.join() === id && deepActiveElement(canvas) === node) open(node, key);
  };
  canvas.addEventListener('keydown', (ev) => {
    if (!pressed || ev.key.length !== 1 || ev.metaKey || ev.ctrlKey || ev.altKey
      || /** @type {Element} */ (ev.target).localName === 'textarea') return;
    ev.preventDefault();
    sayKey(canvas, 'Your last words are being saved. Write here in a moment.');
  });
  return {
    /** Whether the press on block `id` waits. The one before it is forgotten. @param {string} id @param {string} key */
    waits(id, key) {
      pressed = null;
      if (!ctrl.busy() || ctrl.isReadOnly() || ctrl.selected.join() !== id) return false;
      pressed = { id, key, epoch: ctrl.epoch };
      sayKey(canvas, 'Your last words are being saved. This opens in a moment.');
      return true;
    },
    /** Lets an answer change the canvas. @param {(texts: boolean) => void} run `texts`: whether a text is open */
    answer: (run) => lettersFirst(canvas, (texts) => {
      run(texts);
      setTimeout(carryOut); // after an Undo that waited too
    }),
  };
}
