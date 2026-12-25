// Undo while a picture is made ready gives that picture up, the newest first, and leaves the page alone. The picture
// isn't on the page yet, so Undo would otherwise take the author's last words. Then the picture would go in as a new
// step, which empties Redo, and the words could not be had back.
import { holdFields } from '../canvas/open-form.js';
import { lendUndo } from './bar.js';

/** The pictures on their way into each editor, the newest last. Each gives itself up, or answers false when it isn't
 * for the page that is open now. @type {WeakMap<Element, (() => boolean)[]>} */
const coming = new WeakMap();

/** @param {Element | null} editor @param {AbortSignal} over aborted when the picture is in, or isn't wanted any more
 * @param {() => boolean} here whether the page it is for is the one that is open now @param {() => void} giveUp */
export function undoGivesUp(editor, over, here, giveUp) {
  if (!editor) return;
  const mine = () => {
    if (!here()) return false;
    giveUp();
    return true;
  };
  const all = coming.get(editor) ?? [];
  if (!coming.has(editor)) {
    coming.set(editor, all);
    holdFields(editor, (side, step) => (side === 'undo' && [...all].reverse().some((one) => one())) || step());
  }
  all.push(mine);
  // The button is off on a page with no step of its own, and on another page than the picture's it stays off.
  const back = lendUndo(editor.querySelector('[data-slot=agility-bar]'),
    { title: 'Undo Added picture', run: giveUp, here });
  over.addEventListener('abort', () => {
    all.splice(all.indexOf(mine), 1);
    back();
  }, { once: true });
}
