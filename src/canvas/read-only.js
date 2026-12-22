// What the canvas adds under a block's words for the author alone: an action's missing address, and the label of a
// type that can't be edited here. Both share the small line an action hint has always had.
import { typeName } from '../model/block-type-name.js';
import { isReadOnlyType } from '../model/plain-block.js';
import { appendActionHint } from './action.js';

/** Names the block's type and says it is read-only, on screen and in the block's description. `named` is off where
 * the canvas stands in for the reader's page, which has no labels.
 * @param {HTMLElement} group @param {import('../model/types.js').Block} block @param {boolean} named */
export function appendHints(group, block, named) {
  appendActionHint(group, block);
  if (!named || !isReadOnlyType(block)) return;
  const words = `${typeName(block.type)}: read-only`;
  const label = group.ownerDocument.createElement('small');
  label.dataset.slot = 'agility-read-only';
  label.textContent = words;
  // In an article the words sit in a centred column, and the label keeps to it.
  label.style.cssText = 'display: block; margin-inline: auto; max-inline-size: var(--agility-column)';
  const described = group.getAttribute('aria-description');
  const gap = described && !described.endsWith('.') ? '. ' : ' ';
  group.setAttribute('aria-description', described ? `${described}${gap}Read-only` : 'Read-only');
  group.append(label);
}
