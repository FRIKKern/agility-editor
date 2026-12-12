import { blockName } from '../model/block-name.js';
import { boundField, shortFieldTitle } from '../model/bound-display.js';
import { isImageBlock } from '../model/image-name.js';
import { GONE } from '../model/missing-field.js';
import { withoutStop } from '../model/short-label.js';

/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

/**
 * The names of the blocks a panel may point at, by id: blocks whose id is a non-empty string seen once.
 * Blocks with the same name get ordinals in document order, skipping numbers already in use as names.
 * @param {readonly unknown[]} blocks @param {(block: unknown) => unknown} idOf
 * @param {DocValues} [doc] @param {FieldTitles} [fields]
 * @param {import('../model/bound-display.js').ReaderGap[]} [gaps] @returns {Map<string, string>}
 */
export function blockNames(blocks, idOf, doc, fields, gaps = []) {
  const ids = blocks.map(idOf);
  const missing = new Map(gaps.map((gap) => [gap.blockId, gap]));
  /** @type {Map<string, string>} */ const names = new Map();
  /** @type {Map<string, number>} */ const counts = new Map();
  blocks.forEach((block, i) => {
    const id = ids[i];
    if (typeof id === 'string' && id.trim() && ids.indexOf(id) === i && ids.lastIndexOf(id) === i) {
      const field = missing.has(id) && !isImageBlock(block) && boundField(block);
      // A field the document no longer has is named as the author wrote it, in quotes, as Check page names it.
      const name = !field ? blockName(block, doc, fields)
        : missing.get(id)?.message.startsWith(GONE) ? `“${field}”` : shortFieldTitle(field, fields);
      names.set(id, name);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  });
  /** @type {Map<string, number>} */ const ordinals = new Map();
  for (const [id, name] of names) {
    if (counts.get(name) === 1) continue;
    let ordinal = (ordinals.get(name) ?? 0) + 1;
    while (counts.has(`${name} ${ordinal}`)) ordinal++;
    ordinals.set(name, ordinal);
    names.set(id, `${name} ${ordinal}`);
  }
  return names;
}

/** A block's name, then what a panel says about it: "A plain background — Shown as a text stand-in."
 * @param {string} name @param {string} words */
export const nameDash = (name, words) => `${withoutStop(name)} — ${words}`;
