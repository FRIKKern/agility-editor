// What the author has written and the page hasn't got, each with the place it belongs to: for Copy my edit
// (standalone-conflict.js), which must leave no words out (docs/TEXT-OWNER.md).
import { formWords } from '../canvas/open-form.js';
import { stepName } from '../model/block-said.js';
import { fieldsSaid } from './fields-said.js';

/** `words`: plain, or a paragraph's formatted content. @typedef {{ where: string, words: unknown }} HeldWords */

/** An open text goes into the page as Copy is pressed. One that is open still was refused.
 * @param {import('./standalone-shell.js').ShellEditor} editor @returns {HeldWords[]} */
export function heldWords(editor) {
  const place = (/** @type {string | undefined} */ id, /** @type {string} */ part) => {
    const block = editor.section?.blocks.find((each) => each.id === id);
    return block ? `${stepName(block)}, ${part}` : part;
  };
  const box = /** @type {HTMLTextAreaElement | null} */ (editor.querySelector('[data-slot=agility-text]'));
  const form = formWords(editor.querySelector('[data-slot=agility-canvas]'));
  return [
    ...box ? [{ where: place(/** @type {HTMLElement | null} */ (box.closest('[data-block-id]'))?.dataset.blockId,
      'open text'), words: box.value }] : [],
    ...form ? [{ where: place(form.id, 'Edit paragraph'), words: form.words },
      { where: place(form.id, 'Link URL'), words: form.address }] : [],
    ...fieldsSaid(editor).held(),
  ];
}
