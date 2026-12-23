import { blockName } from '../model/block-name.js';
import { withShort } from './said-fit.js';

/** @typedef {import('../model/types.js').Block} Block */

/**
 * Says which edit was left unapplied when the author left a block: the marked field and its error, else the part a
 * collection reports as edited (a List names the item whose words changed), else the block content.
 * @param {Element | undefined} node @param {Block | null} block @param {boolean} composing
 * @param {{ node: HTMLElement, edited?: () => string }} [collection]
 */
export function unappliedNotice(node, block, composing, collection) {
  const field = node?.querySelector('[data-invalid]')?.closest('ui-field');
  const reason = field?.querySelector('ui-field-error')?.textContent
    || (composing ? 'Text composition was in progress.' : 'The editor could not apply the change.');
  const label = field?.querySelector('ui-field-label')?.textContent || collection?.edited?.() || 'Block content';
  const name = blockName(block);
  return withShort(`Your edit to ${label} on “${name}” wasn’t applied. ${reason} Select the block to return to it.`,
    `Your edit to ${label} wasn’t applied.`);
}
