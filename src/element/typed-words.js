// What the author has written on Agility's own page and the page hasn't got, each piece with the name of where it
// stands, for Copy my edit (../chrome/standalone-conflict.js). What was emptied is '', so that the bar can say that it
// isn't in the copy. It is only read: nothing is applied, closed or changed.
import { textHolds } from '../canvas/marked-words.js';
import { formIn, textIn } from '../canvas/open-form.js';
import { typedBy } from '../chrome/lost-words.js';
import { blockName } from '../model/block-name.js';
import { NUMBERS } from './open-words.js';

/** @param {any} editor @returns {import('../chrome/lost-words.js').Typed[]} */
export function typedWords(editor) {
  const form = formIn(editor), box = textIn(editor), [words, address] = form?.words() ?? [];
  const numbers = [...editor.ownerDocument.querySelectorAll(NUMBERS)].map((field) => ({ id: editor.selected[0],
    at: `${field.querySelector('ui-field-label').textContent} under Layout`,
    words: field.querySelector('input').value }));
  const block = (/** @type {any} */ id) => editor.section?.blocks.find((/** @type {any} */ each) => each.id === id);
  /** @type {import('../chrome/lost-words.js').Typed[]} */ const all = [
    // A text that was refused stays open, with the reason in its title (../canvas/hands.js), also once it is typed back
    // to what the page has. Then nothing in it is left to copy.
    { at: 'The open text', id: box?.closest('[data-block-id]')?.getAttribute('data-block-id'),
      words: box?.title && textHolds(box) ? box.value : false },
    { at: 'Edit paragraph', id: form?.id, words },
    { at: 'Link URL in Edit paragraph', id: form?.id, words: address || false },
    ...typedBy(editor), ...numbers,
  ];
  return all.filter(({ words = false }) => words !== false).map(({ at, id, on, words }) => ({
    words: `${words}`.trim() && words,
    at: `${at} on “${on ?? blockName(block(id), editor.values, editor.fields)}”` }));
}
