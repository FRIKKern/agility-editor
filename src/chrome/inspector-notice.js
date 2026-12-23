import { blockName } from '../model/block-name.js';
import { withShort } from './said-fit.js';

/** @typedef {import('../model/types.js').Block} Block */

/**
 * Which edit isn't applied, and why: the marked field and its error, else the part a collection reports as edited (a
 * List names the item whose words changed), else the block content.
 * @param {Element | undefined} node @param {Block | null} block @param {boolean} composing
 * @param {{ node: HTMLElement, edited?: () => string }} [collection]
 */
export function unapplied(node, block, composing, collection) {
  const field = node?.querySelector('[data-invalid]')?.closest('ui-field');
  const reason = field?.querySelector('ui-field-error')?.textContent
    || (composing ? 'A letter in it was not finished.' : 'The editor could not apply the change.');
  const label = field?.querySelector('ui-field-label')?.textContent || collection?.edited?.() || 'Block content';
  return { label, name: blockName(block), reason, composing };
}
/** @typedef {ReturnType<typeof unapplied>} Unapplied */
/** @typedef {'undo' | 'redo'} Side */
const NAMED = 3;
const nameOf = (/** @type {Side} */ side) => side === 'undo' ? 'Undo' : 'Redo';

/** The author has left the block. @param {Unapplied} edit */
export const leftNotice = ({ label, name, reason }) => withShort(
  `Your edit to ${label} on “${name}” wasn’t applied. ${reason} Select the block to return to it.`,
  `Your edit to ${label} wasn’t applied.`);

/** The host has locked the page, and the author has words that aren't in it.
 * @param {'text' | 'form' | 'panel'} place where they are */
export const lockedNotice = (place) => withShort(
  `This page can’t be edited now. Your words are still in the ${place === 'panel' ? '' : 'open '}${place}. ${
    'Copy them, or wait.'}`, `Page locked. Your words are still in the ${place}.`);

/** Undo or Redo would write over it. @param {Side} side @param {Unapplied} edit
 * @param {boolean} touch whether the author works by touch, without an Escape */
export const waitsNotice = (side, { label, name, reason, composing }, touch) => composing
  ? withShort(`${nameOf(side)} waits. Finish the letter you are writing first.`,
    `${nameOf(side)} waits. Finish the letter first.`)
  : withShort(`${nameOf(side)} waits. Your edit to ${label} on “${name}” isn’t applied. ${reason}${
    touch ? '' : ' Escape in the field gives it up.'}`, `${nameOf(side)} waits: ${label} isn’t applied.`);

/** Layout numbers that couldn't be applied when the author went on. @param {string} name of the block
 * @param {string} numbers @param {string} reason */
export const numbersNotice = (name, numbers, reason) => withShort(
  `Not applied on “${name}”: ${numbers}. ${reason}`, `Not applied: ${numbers}.`);
/** Something else took their place. @param {string} did @param {string} numbers */
export const numbersGone = (did, numbers) => withShort(
  `${did}, so numbers you hadn’t applied are gone: ${numbers}.`, `Numbers gone: ${numbers}.`);

/** The block that has `written`, not applied, is changed by Undo or Redo, or deleted. The author can write the words
 * again, so none of them is cut: what stands in “ ” may be (said-fit.js). Of many, as in a list, the first are named.
 * @param {Side | undefined} side @param {string} name of the block @param {string[]} written */
export function goneNotice(side, name, written) {
  const all = written.filter((each) => !/^data:/i.test(each))
    .map((each) => each.replace(/\s+/g, ' ').replace(/[“”]/g, '"').trim()).filter(Boolean);
  const words = all.slice(0, NAMED).join('; ') + (all.length > NAMED ? `; and ${all.length - NAMED} more` : '');
  const did = side ? `${nameOf(side)} changed “${name}”` : `“${name}” is deleted`;
  const short = side ? `${nameOf(side)} changed the block` : 'The block is deleted';
  return words ? withShort(`${did}, so words you hadn’t applied there are gone: ${words}`, `${short}. Gone: ${words}`)
    : withShort(`${did}, so your edit that wasn’t applied there is gone.`, `${short}. An edit is gone.`);
}
