// Words the author left in a block's fields that couldn't be applied. They are kept for that block, with what was said
// of them, until the author comes back to it, or the block is gone or changed by Undo. The fields themselves are
// shared by all blocks of a kind, so nothing about these words is read from a field.
import { unappliedNotice } from './inspector-notice.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @template Collection @typedef {{ kind: string, values: Map<string, string>, collection?: Collection,
 *   notice: string }} Kept */

/** @template {{ node: HTMLElement, edited?: () => string }} Collection */
export function keptWords() {
  /** @type {Map<string, Kept<Collection>>} */ const kept = new Map();
  return {
    /** @param {Block} block @param {string} kind @param {{ key: string, input: { value: string } }[]} fields those
     * that differ @param {Element | undefined} node where they stand @param {boolean} composing
     * @param {Collection} [collection] a list or a form, kept as it is */
    keep(block, kind, fields, node, composing, collection) {
      const values = new Map(fields.map(({ key, input }) => [key, input.value]));
      kept.set(block.id, { kind, values, collection,
        notice: unappliedNotice(node ?? collection?.node, block, composing, collection) });
    },
    /** What is kept for a block of this kind, which it then no longer is. @param {string | undefined} id
     * @param {string} kind @returns {Kept<Collection> | undefined} */
    take(id, kind) {
      const found = kept.get(id);
      kept.delete(id);
      return found?.kind === kind ? found : undefined;
    },
    drop(/** @type {string | undefined} */ id) { kept.delete(id); },
    /** Only these blocks are still there. @param {ReadonlySet<string>} ids */
    only(ids) { for (const id of kept.keys()) if (!ids.has(id)) kept.delete(id); },
    clear() { kept.clear(); },
    /** What was said of one block's words. @param {string} id */
    said: (id) => kept.get(id)?.notice,
    /** The last that was said, of any. */
    get notice() { return [...kept.values()].at(-1)?.notice; },
  };
}
