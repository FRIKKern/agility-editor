// Words in the panel's fields that couldn't be applied when the author left the block. They come back in the fields
// with the block, unless it is deleted, or Undo or Redo changes it meanwhile (docs/TEXT-OWNER.md, "Undo and Redo").
import { editable, inputWords } from './block-inspector-one.js';
import { leftNotice } from './inspector-notice.js';

export { unapplied } from './inspector-notice.js';

/** `values`: what stood in each field; `collection`: the list or form, which keeps its own; `written`: the words.
 * @typedef {{ kind: string, values: Map<string, string>, collection?: Collection, written: string[], left: Unapplied
 * }} Kept */
/** @typedef {import('./inspector-notice.js').Unapplied} Unapplied */
/** @typedef {import('./block-inspector-one.js').Draft} Draft */
/** @typedef {ReturnType<typeof COLLECTIONS[keyof typeof COLLECTIONS]>} Collection */
/** @import { COLLECTIONS } from './block-inspector-collections.js' */

export function keptWords() {
  /** @type {Map<string, Kept>} by block */ const drafts = new Map();
  return {
    drafts,
    /** @param {string} id @param {string} kind @param {Unapplied} left @param {readonly Draft[]} fields
     * @param {Collection} [collection] */
    keep(id, kind, left, fields, collection) {
      const values = new Map(fields.filter(editable)
        .filter(({ input, key, baseline }) => inputWords(key, input.value) !== baseline)
        .map(({ key, input }) => [key, input.value]));
      drafts.set(id, { kind, values, collection, left, written: [...values.values(), ...collection?.written() ?? []] });
    },
    /** The last block that was left so, and what the panel says of it. */
    last() {
      const [from = '', kept] = [...drafts].at(-1) ?? [];
      return { from, notice: kept ? leftNotice(kept.left) : '' };
    },
    /** @param {(id: string) => boolean} gone @returns {string[][]} the words, for each */
    letGo(gone) {
      const all = [...drafts].filter(([id]) => gone(id));
      for (const [id] of all) drafts.delete(id);
      return all.map(([, { written }]) => written);
    },
  };
}
