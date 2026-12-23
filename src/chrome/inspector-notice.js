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
    || (composing ? 'Text composition was in progress.' : 'The editor could not apply the change.');
  const label = field?.querySelector('ui-field-label')?.textContent || collection?.edited?.() || 'Block content';
  return { label, name: blockName(block), reason };
}
/** @typedef {ReturnType<typeof unapplied>} Unapplied */
/** @typedef {'undo' | 'redo'} Side */
const nameOf = (/** @type {Side} */ side) => side === 'undo' ? 'Undo' : 'Redo';

/** The author has left the block. @param {Unapplied} edit */
export const leftNotice = ({ label, name, reason }) => withShort(
  `Your edit to ${label} on “${name}” wasn’t applied. ${reason} Select the block to return to it.`,
  `Your edit to ${label} wasn’t applied.`);

/** Undo or Redo would write over it. @param {Side} side @param {Unapplied} edit */
export const waitsNotice = (side, { label, name, reason }) => withShort(
  `${nameOf(side)} waits. Your edit to ${label} on “${name}” isn’t applied. ${reason}`,
  `${nameOf(side)} waits: ${label} isn’t applied.`);

/** The block that has `written`, not applied, is changed by Undo or Redo, or deleted. The author can write the words
 * again, so none of them is cut: what stands in “ ” may be (said-fit.js).
 * @param {Side | undefined} side @param {string[]} written */
export function goneNotice(side, written) {
  const words = written.filter((each) => !/^data:/i.test(each))
    .map((each) => each.replace(/\s+/g, ' ').replace(/[“”]/g, '"').trim()).filter(Boolean).join('; ');
  const did = side ? `${nameOf(side)} changed the block` : 'The block is deleted';
  return words ? withShort(`${did}, so words you hadn’t applied there are gone: ${words}`, `${did}. Gone: ${words}`)
    : withShort(`${did}, so your edit that wasn’t applied there is gone.`, `${did}. An edit is gone.`);
}
