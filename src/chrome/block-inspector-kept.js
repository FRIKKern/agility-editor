// Words in the panel's fields that couldn't be applied when the author left the block. They come back in the fields
// with the block. When it is deleted, or Undo or Redo changes it meanwhile, they are put aside, and come back when Undo
// or Redo makes the block again what it was (docs/TEXT-OWNER.md, "Undo and Redo").
import { stepName } from '../model/block-said.js';
import { inspectorKind } from './block-inspector-markup.js';
import { editable, inputWords } from './block-inspector-one.js';
import { leftNotice, lockedNotice } from './inspector-notice.js';

export { unapplied } from './inspector-notice.js';

/** `block`: as it was then; `values`: what stood in each field; `collection`: the list or form, which keeps its own;
 * `written`: the words, each with the name of its field.
 * @typedef {{ block: Block, kind: string, values: Map<string, string>, collection?: Collection, written: Written[],
 *   left: Unapplied }} Kept */
/** @typedef {{ label: string, words: string }} Written */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./inspector-notice.js').Unapplied} Unapplied */
/** @typedef {import('./block-inspector-one.js').Draft} Draft */
/** @typedef {ReturnType<typeof COLLECTIONS[keyof typeof COLLECTIONS]>} Collection */
/** @import { COLLECTIONS } from './block-inspector-collections.js' */

const changed = (/** @type {Draft} */ draft) => editable(draft)
  && inputWords(draft.key, draft.input.value) !== draft.baseline;
/** @param {readonly Draft[]} fields @param {Collection} [collection] @returns {Written[]} */
const writtenIn = (fields, collection) => [...fields.filter(changed).map(({ field, input }) => ({
  label: field.querySelector('ui-field-label')?.textContent ?? '', words: input.value })),
...collection?.written() ?? []];

export function keptWords() {
  /** @type {Map<string, Kept>} by block */ const drafts = new Map();
  /** @type {Kept[]} */ let aside = [];
  let shut = false;
  /** A list or a form reads nothing on a page the host has locked. So this is what stood in it as that began.
   * @type {Pick<Kept, 'left' | 'written'> | null} */ let stuck = null;
  return {
    drafts,
    /** @param {Block} block @param {Unapplied} left @param {readonly Draft[]} fields
     * @param {Collection} [collection] */
    keep(block, left, fields, collection) {
      const values = new Map(fields.filter(changed).map(({ key, input }) => [key, input.value]));
      drafts.set(block.id, { block, kind: inspectorKind(block), values, collection, left,
        written: stuck?.written ?? writtenIn(fields, collection) });
    },
    /** Whether the host has locked the page. @param {boolean} on @param {() => Unapplied | null} look
     * @param {Collection} [collection] */
    lock(on, look, collection) {
      const left = on && !shut && collection ? look() : null;
      if (left) stuck = { left, written: collection.written() };
      else if (!on) stuck = null;
      shut = on;
    },
    /** The panel shows this block now, and what was kept for it. @param {string | undefined} id @param {Kept} [kept] */
    turn(id, kept) {
      drafts.delete(id);
      stuck = shut && kept?.collection ? kept : null;
    },
    get stuck() { return stuck?.left ?? null; },
    /** Everything written that the page hasn't got: here, and in the blocks the author has left.
     * @param {Block | null} block @param {readonly Draft[]} [fields] @param {Collection} [collection]
     * @returns {import('./held-words.js').HeldWords[]} */
    held(block, fields = [], collection) {
      const here = block ? [{ block, written: stuck?.written ?? writtenIn(fields, collection) }] : [];
      return [...here, ...drafts.values()].flatMap(({ block, written }) => written.map(({ label, words }) => (
        { where: `${stepName(block)}, ${label}`, words })));
    },
    /** The last block that was left so, and what the panel says of it. On a page the host has locked, words that stand
     * in the fields come first. @param {boolean} typed whether there are any */
    last(typed) {
      const [from = '', kept] = [...drafts].at(-1) ?? [], here = shut && (typed || stuck);
      if (!here) return { from, notice: kept ? leftNotice(kept.left) : '' };
      const locked = lockedNotice('panel');
      return { from: '', notice: kept ? `${locked} ${leftNotice(kept.left)}` : locked };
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
