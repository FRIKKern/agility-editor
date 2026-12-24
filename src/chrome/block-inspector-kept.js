// Words in the panel's fields that couldn't be applied when the author left the block. They come back in the fields
// with the block. When it is deleted, or Undo or Redo changes it meanwhile, they are put aside, and come back when Undo
// or Redo makes the block again what it was (docs/TEXT-OWNER.md, "Undo and Redo").
import { inspectorKind } from './block-inspector-markup.js';
import { editable, inputWords } from './block-inspector-one.js';
import { leftNotice } from './inspector-notice.js';

export { unapplied } from './inspector-notice.js';

/** `block`: as it was then; `values`: what stood in each field; `collection`: the list or form, which keeps its own;
 * `written`: the words.
 * @typedef {{ block: Block, kind: string, values: Map<string, string>, collection?: Collection, written: string[],
 *   left: Unapplied }} Kept */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./inspector-notice.js').Unapplied} Unapplied */
/** @typedef {import('./block-inspector-one.js').Draft} Draft */
/** @typedef {ReturnType<typeof COLLECTIONS[keyof typeof COLLECTIONS]>} Collection */
/** @import { COLLECTIONS } from './block-inspector-collections.js' */

export function keptWords() {
  /** @type {Map<string, Kept>} by block */ const drafts = new Map();
  /** @type {Kept[]} */ let aside = [];
  return {
    drafts,
    /** @param {Block} block @param {Unapplied} left @param {readonly Draft[]} fields
     * @param {Collection} [collection] */
    keep(block, left, fields, collection) {
      const values = new Map(fields.filter(editable)
        .filter(({ input, key, baseline }) => inputWords(key, input.value) !== baseline)
        .map(({ key, input }) => [key, input.value]));
      drafts.set(block.id, { block, kind: inspectorKind(block), values, collection, left,
        written: [...values.values(), ...collection?.written() ?? []] });
    },
    /** The last block that was left so, and what the panel says of it. */
    last() {
      const [from = '', kept] = [...drafts].at(-1) ?? [];
      return { from, notice: kept ? leftNotice(kept.left) : '' };
    },
    /** Puts aside what is kept for these blocks. @param {(id: string) => boolean} gone */
    letGo(gone) {
      const all = [...drafts].filter(([id]) => gone(id)), lost = all.map(([, kept]) => kept);
      for (const [id] of all) drafts.delete(id);
      aside.push(...lost);
      return lost;
    },
    /** Takes back what was put aside for a block that is `again` what it was, unless newer words are kept for it.
     * @param {(kept: Kept) => boolean} again */
    giveBack(again) {
      const back = aside.filter((kept) => !drafts.has(kept.block.id) && again(kept));
      for (const kept of back) drafts.set(kept.block.id, kept);
      aside = aside.filter((kept) => !back.includes(kept));
      return back;
    },
  };
}
