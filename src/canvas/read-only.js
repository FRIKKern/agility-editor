// What the canvas adds under a block's words for the author alone: an action's missing address, what readers are not
// shown of the block, and the label of a type that can't be edited here.
import { plainType } from '../model/content-fields.js';
import { typeName } from '../model/block-type-name.js';
import { isReadOnlyType } from '../model/plain-block.js';
import { MORE } from '../model/plain-runs.js';
import { hiddenParts, isUnknownBlock } from '../model/unknown-blocks.js';
import { appendActionHint } from './action.js';

// In an article the words sit in a centred column, and these lines keep to it.
const COLUMN = 'display: block; margin-inline: auto; max-inline-size: var(--agility-column)';

/** Adds a sentence to what a screen reader says of the block. @param {HTMLElement} group @param {string} words */
function describe(group, words) {
  const described = group.getAttribute('aria-description');
  const gap = described && !described.endsWith('.') ? '. ' : ' ';
  group.setAttribute('aria-description', described ? `${described}${gap}${words}` : words);
}

/** Shows the author each word readers don't get, after the name of its field. @param {HTMLElement} group
 * @param {import('../model/types.js').Block} block */
function appendHidden(group, block) {
  const { parts, cut } = hiddenParts(block), doc = group.ownerDocument;
  if (!parts.length) return;
  const words = isUnknownBlock(block) ? 'Readers don’t see this block' : 'Readers don’t see this part';
  const note = doc.createElement('div');
  note.dataset.slot = 'agility-author-only';
  note.style.cssText = `${COLUMN}; font-size: 0.8125em; overflow-wrap: anywhere`;
  const say = (/** @type {string} */ text) => {
    const line = doc.createElement('small');
    line.textContent = text;
    line.style.display = 'block';
    note.append(line);
  };
  say(`${words}:`);
  for (const { at, type, lines } of parts) {
    if (type !== undefined && at) say(`${at}: ${typeName(type)}`);
    for (const line of lines) say(`${line.at}: ${line.text}`);
  }
  if (cut) say(MORE[0].text);
  describe(group, words);
  group.append(note);
}

/** Says under the block, and in its description, what readers don't see of it, and its type when it is read-only.
 * `named` is off where the canvas stands in for the reader's page, which has no labels. `stored` is the block as it is
 * saved, `block` with its field's value.
 * @param {HTMLElement} group @param {import('../model/types.js').Block} block @param {boolean} named
 * @param {import('../model/types.js').Block} [stored] */
export function appendHints(group, block, named, stored = block) {
  appendActionHint(group, block);
  if (named) appendHidden(group, stored);
  if (!named || !isReadOnlyType(block)) return;
  const words = `${typeName(plainType(block.type))}: read-only`;
  const label = group.ownerDocument.createElement('small');
  label.dataset.slot = 'agility-read-only';
  label.textContent = words;
  label.style.cssText = COLUMN;
  describe(group, 'Read-only');
  group.append(label);
}
