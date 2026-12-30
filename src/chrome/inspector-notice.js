import { fieldSource } from '../core/block-content.js';
import { blockName } from '../model/block-name.js';
import { withShort } from './said-fit.js';

/** @typedef {import('../model/types.js').Block} Block */

/**
 * Which edit isn't applied, and why: the marked field and its error, else the part a collection reports as edited (a
 * List names the item whose words changed), else the block content.
 * @param {Element | undefined} node @param {Block | null} block @param {boolean} composing
 * @param {{ node: HTMLElement, edited?: () => string }} [collection]
 * `out`: how the author gives it up. Escape puts back what is stored in an emptied field only when it needs words. A
 * link target doesn't: emptied, it would go from the heading, so the stored one is named instead. A new question has
 * nothing to get back, and only its example holds it.
 */
export function unapplied(node, block, composing, collection) {
  const field = node?.querySelector('[data-invalid]')?.closest('ui-field');
  const reason = field?.querySelector('ui-field-error')?.textContent
    || (composing ? 'A letter in it was not finished.' : 'The editor could not apply the change.');
  const label = field?.querySelector('ui-field-label')?.textContent || collection?.edited?.() || 'Block content';
  const target = field?.querySelector('[data-invalid][name=anchor]') ? fieldSource(block, 'anchor') : '';
  const out = !field ? 'Write what stood there to give it up.'
    : field.querySelector('[data-invalid][name=form-label-new]') ? 'Write the question, or empty its example.'
    : `Correct it, or ${target ? `write “${target}” again` : 'empty the field and press Escape'}.`;
  return { label, name: blockName(block), reason, composing, out };
}
/** @typedef {Omit<ReturnType<typeof unapplied>, 'out'> & { out?: string }} Unapplied `out`: none for numbers in Layout,
 * which Escape puts back */
/** @typedef {'undo' | 'redo'} Side */
const NAMED = 3;
const nameOf = (/** @type {Side} */ side) => side === 'undo' ? 'Undo' : 'Redo';

/** The author has left the block. @param {Unapplied} edit */
export const leftNotice = ({ label, name, reason }) => withShort(
  `Your edit to ${label} on “${name}” wasn’t applied. ${reason} Select the block to return to it.`,
  `Your edit to ${label} wasn’t applied.`);

/** Undo or Redo would write over it. @param {Side} side @param {Unapplied} edit
 * @param {boolean} touch whether the author works by touch, without an Escape */
export const waitsNotice = (side,
  { label, name, reason, composing, out = 'Escape in the field gives it up.' }, touch) => composing
  ? withShort(`${nameOf(side)} waits. Finish the letter you are writing first.`,
    `${nameOf(side)} waits. Finish the letter first.`)
  : withShort(`${nameOf(side)} waits. Your edit to ${label} on “${name}” isn’t applied. ${reason}${
    touch ? '' : ` ${out}`}`, `${nameOf(side)} waits: ${label} isn’t applied.`);

export const REFUSED = 'The editor refused the change.';
/** Layout numbers that couldn't be applied when the author went on, or a button there that an app said no to.
 * @param {string} name of the block, or of the layout
 * @param {string} numbers @param {string} reason */
export const numbersNotice = (name, numbers, reason) => withShort(
  `Not applied on “${name}”: ${numbers}. ${reason}`, `Not applied: ${numbers}.`);
/** Something else took their place. @param {string} did @param {string} numbers */
export const numbersGone = (did, numbers) => withShort(
  `${did}, so numbers you hadn’t applied are gone: ${numbers}.`, `Numbers gone: ${numbers}.`);

/** Words as they are named. What stands in “ ” may be cut in little room (said-fit.js), and none of these may be: the
 * author can write them again. @param {string} words */
const plain = (words) => words.replace(/\s+/g, ' ').replace(/[“”]/g, '"').trim();

/** The block that has `written`, not applied, is changed by Undo or Redo or in another way, or deleted. The author can
 * write the words again, so none of them is cut. Of many, as in a list, the first are named. It is still said when an
 * Undo has brought the block back, so it says what happened to it.
 * @param {Side | 'change' | 'page' | undefined} side 'page': another page took its place; undefined: it was deleted
 * @param {string} name of the block
 * @param {string[]} written */
export function goneNotice(side, name, written) {
  const all = written.filter((each) => !/^data:/i.test(each)).map(plain).filter(Boolean);
  const words = all.slice(0, NAMED).join('; ') + (all.length > NAMED ? `; and ${all.length - NAMED} more` : '');
  const [did, short] = side === 'page' ? ['The page was replaced', 'The page was replaced']
    : side === 'change' ? [`“${name}” changed`, 'The block changed']
    : side ? [`${nameOf(side)} changed “${name}”`, `${nameOf(side)} changed the block`]
      : [`“${name}” was deleted`, 'The block was deleted'];
  return words ? withShort(`${did}, so words you hadn’t applied there are gone: ${words}`, `${short}. Gone: ${words}`)
    : withShort(`${did}, so your edit that wasn’t applied there is gone.`, `${short}. An edit is gone.`);
}

/** The "Edit paragraph" form went with its paragraph, and `words` in it weren't applied. They end with a full stop, as
 * another sentence can stand after them. An address gets none: it would be read as part of it.
 * @param {string} words @param {boolean} [deleted] false: it was changed; none: the author pressed Cancel
 * @param {string} [address] that `words` may end with */
export function formGone(words, deleted, address = '') {
  const did = deleted === undefined ? 'You pressed Cancel' : `The paragraph was ${deleted ? 'deleted' : 'changed'}`;
  const all = plain(words);
  const named = address && all.endsWith(plain(address)) ? all : all.replace(/[^.,:;!?…]$/, '$&.');
  return named ? withShort(`${did}, so words you hadn’t applied there are gone: ${named}`, `${did}. Gone: ${named}`)
    : withShort(`${did}, so your edit that wasn’t applied there is gone.`, `${did}. An edit is gone.`);
}
