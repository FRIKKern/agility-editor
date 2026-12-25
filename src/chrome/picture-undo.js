// Undo while a picture is made ready gives that picture up, the newest first, and leaves the page alone. The picture
// isn't on the page yet, so Undo would otherwise take the author's last words. Then the picture would go in as a new
// step, which empties Redo, and the words could not be had back.
import { holdFields } from '../canvas/open-form.js';
import { lendUndo } from './bar.js';

/** The pictures on their way into each editor, the newest last. Each gives itself up, or answers false when it isn't
 * for the page that is open now. @type {WeakMap<Element, (() => boolean)[]>} */
const coming = new WeakMap();

/** @param {Element | null} editor @param {AbortSignal} over aborted when the picture is in, or isn't wanted any more
 * @param {() => boolean} giveUp */
export function undoGivesUp(editor, over, giveUp) {
  if (!editor) return;
  const all = coming.get(editor) ?? [];
  if (!coming.has(editor)) {
    coming.set(editor, all);
    holdFields(editor, (side, step) => (side === 'undo' && [...all].reverse().some((one) => one())) || step());
  }
  all.push(giveUp);
  // The button is off on a page with no step of its own.
  const back = lendUndo(editor.querySelector('[data-slot=agility-bar]'),
    { title: 'Undo Added picture', run: () => { giveUp(); } });
  over.addEventListener('abort', () => {
    all.splice(all.indexOf(giveUp), 1);
    back();
  }, { once: true });
}
