// Words in the panel's fields that couldn't be applied when the author left the block. They come back in the fields
// with the block, also when somebody else has changed it. When it is deleted, when Undo or Redo changes it meanwhile,
// or when its fields can't take them any more, they are put aside, and come back when Undo or Redo makes the block
// again what it was (docs/TEXT-OWNER.md, "Undo and Redo").
import { fieldSource } from '../core/block-content.js';
import { inspectorKind } from './block-inspector-markup.js';
import { inputWords, takes, waiting } from './block-inspector-one.js';
import { leftNotice, unapplied } from './inspector-notice.js';
import { LOCKED } from './save-lock.js';

export { unapplied } from './inspector-notice.js';
export { theirsSince } from './theirs-since.js';

/** `block`: as it was then; `values`: what stood in each field; `collection`: the list or form, which keeps its own;
 * `written`: the words; `on`: the block as it was then, without the changes by somebody else that theirs-since.js
 * remembers; `held`: where the words stand (theirs-since.js); `seen`: the block as it was last, as text.
 * @typedef {{ block: Block, kind: string, values: Map<string, string>, collection?: Collection, written: string[],
 *   left: Unapplied, fields: readonly Draft[], on: Record<string, unknown>,
 *   held: import('./theirs-since.js').Held, seen?: string }} Kept */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./inspector-notice.js').Unapplied} Unapplied */
/** @typedef {import('./block-inspector-one.js').Draft} Draft */
/** @typedef {ReturnType<typeof COLLECTIONS[keyof typeof COLLECTIONS]>} Collection */
/** @import { COLLECTIONS } from './block-inspector-collections.js' */

/** Whether the words can go back in the fields for `block` as it is now. @param {Kept} kept @param {Block} block */
export const fits = ({ kind, values, collection }, block) => inspectorKind(block) === kind
  && (collection?.fits(block) ?? true) && [...values.keys()].every((key) => takes(block, key));

/** @param {import('./picture-words.js').PicturePlace} place where pictures are put in
 * @param {readonly { type: string | null, fields: Draft[] }[]} groups the panel's fields, by the kind of block
 * @param {() => void} refresh reads them again */
export function keptWords(place, groups, refresh) {
  /** @type {Map<string, Kept>} by block */ const drafts = new Map();
  /** @type {Kept[]} */ let aside = [];
  // An app took them, and then said no. Newer words in the same field stand.
  place.back = (block, set) => {
    const { id } = block, fields = groups.find(({ type }) => type === inspectorKind(block))?.fields ?? [];
    const mine = fields.filter(({ key }) => typeof set[key] === 'string');
    if (place.block()?.id === id) for (const draft of mine) {
      const words = String(set[draft.key]), stored = inputWords(draft.key, fieldSource(block, draft.key));
      // Chosen again meanwhile, the block came without them.
      if (draft.baseline === stored && draft.input.value === stored) draft.input.value = words;
      draft.baseline = stored;
    } else {
      const values = new Map([...mine.map(({ key }) => /** @type {const} */ ([key, String(set[key])])),
        ...drafts.get(id)?.values ?? []]);
      drafts.set(id, { block, kind: inspectorKind(block), values, fields, left: unapplied(undefined, block, false),
        on: block, held: { mine: [...values.keys()], level: true }, written: [...values.values()] });
    }
    refresh();
  };
  return {
    drafts,
    /** @param {Block} block @param {Unapplied} left @param {readonly Draft[]} fields
     * @param {Collection | undefined} collection @param {Kept['on']} on @param {Kept['held']} held */
    keep(block, left, fields, collection, on, held) {
      const values = waiting(fields);
      drafts.set(block.id, { block, kind: inspectorKind(block), values, collection, left, on, held, fields,
        written: [...values.values(), ...(collection?.written() ?? []).map(([, words]) => words)] });
    },
    /** What isn't in the page, of the block the fields show and of each one that was left, by the names of the fields.
     * @param {Block | null} block @param {readonly Draft[]} [fields] @param {Collection} [collection] */
    typed(block, fields = [], collection = undefined) {
      const name = (/** @type {readonly Draft[]} */ all, /** @type {string} */ key) =>
        all.find((each) => each.key === key)?.field.querySelector('ui-field-label')?.textContent ?? '';
      return [...drafts.values(), { block, values: waiting(fields), fields, collection }].flatMap((each) =>
        [...[...each.values].map(([key, words]) => [name(each.fields, key), words]),
          ...each.collection?.written() ?? []].map(([at, words]) => ({ at, words, id: each.block?.id })));
    },
    /** The last block that was left so, and what the panel says of it, after what it says of the fields it shows.
     * @param {number} marked how many of them have a fault @param {boolean} waits words wait there on a locked page */
    last(marked, waits) {
      const [from = '', kept] = [...drafts].at(-1) ?? [], notice = kept ? leftNotice(kept.left) : '';
      const message = `Fix the marked field${marked === 1 ? '' : 's'} before applying.`;
      return { from, status: [waits && LOCKED, marked && message, notice].filter(Boolean).join(' ') };
    },
    /** An address gives way to a picture that came later, and nothing is kept for a block that is gone.
     * @param {ReadonlySet<string>} [there] */
    tidy(there) {
      for (const [id, kept] of drafts) {
        const { values, collection, left } = kept;
        if (values.has('src') && place.came(id, kept.on.src)) {
          values.delete('src');
          kept.written = [...values.values()];
          kept.left = { ...left, label: 'Block content', reason: 'The editor could not apply the change.' };
          if (!values.size && !collection) drafts.delete(id);
        }
        if (there && !there.has(id)) drafts.delete(id);
      }
    },
    /** Puts aside what is kept for these blocks. @param {(id: string, kept: Kept) => boolean} gone */
    letGo(gone) {
      const all = [...drafts].filter(([id, kept]) => gone(id, kept)), lost = all.map(([, kept]) => kept);
      for (const [id] of all) drafts.delete(id);
      aside.push(...lost);
      return lost;
    },
    /** Takes back what was put aside for a block that is `again` what it was, unless newer words are kept for it.
     * @param {(kept: Kept) => boolean} again @param {(kept: Kept) => boolean} [replaced] */
    giveBack(again, replaced = undefined) {
      if (replaced) aside = aside.filter((kept) => !replaced(kept));
      const back = aside.filter((kept) => !drafts.has(kept.block.id) && again(kept));
      for (const kept of back) drafts.set(kept.block.id, kept);
      aside = aside.filter((kept) => !back.includes(kept));
      return back;
    },
  };
}
