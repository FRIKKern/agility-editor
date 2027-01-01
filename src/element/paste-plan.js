// Several lines pasted in a paragraph: each is a paragraph of its own, in one step. What stood before the caret is in
// front of the first, and what stood after it follows the last.
import { cleanText } from '../canvas/clean-text.js';
import { patchSet, replacesUnseen, storedWords } from '../core/block-content.js';
import { after, written } from './join-plan.js';
import { insertParagraphs } from './new-paragraphs.js';

/** @import { Section } from '../model/types.js' */

/** @param {Section} section @param {import('./join-plan.js').Open} open @param {string} value the first paragraph
 * @param {string[]} tail the others @param {{ raw: string, from: number, to: number }} pasted @param {number} at where
 * the last line ends in the last of them
 * @returns {import('./join-plan.js').Join | string} why it can't be */
export function pastePlan(section, open, value, tail, { raw, from, to }, at) {
  const { own, me, hidden, ops, page, typed } = written(section, open, raw);
  const block = page.blocks.find((each) => each.id === me);
  if (hidden || !block) return 'hidden';
  // `open.field` is that of the block over a new paragraph, as a caption. The lines go in paragraphs only.
  const fresh = open.continuation && !own, now = storedWords(block, 'text').words ?? '';
  /** @type {import('./proof.js').EditorOp[]} */ const more = [];
  if (!fresh) {
    const set = patchSet(block, 'text', value);
    if (replacesUnseen(block, set, now)) return 'hidden';
    if (value !== now) more.push({ op: 'patch-block', id: me, set });
  }
  const last = insertParagraphs(page, me, fresh ? [value, ...tail] : tail, more);
  after(page, more);
  // The words are stored without the spaces round them.
  const place = (/** @type {number} */ letter) => typed ? cleanText(raw, true, letter).length : letter;
  const made = more.flatMap((op) => op.op === 'insert-after' ? [op.block.id] : []);
  return { ops: [...ops, ...more], typed, to: last, at, front: '', rest: '', ids: fresh ? made : [me, ...made],
    caret: { undo: fresh ? { id: me, place: 0, mode: 'draft' } : { id: me, from: place(from), place: place(to) },
      redo: { id: last, place: at } } };
}
