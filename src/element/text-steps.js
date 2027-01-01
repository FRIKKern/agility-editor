// The step that puts a finished text in the page (canvas-writing.js): its words, and the paragraphs written below it.
import { blockEditLabel, patchSet, replacesUnseen } from '../core/block-content.js';
import { insertParagraphs, waiting } from './new-paragraphs.js';

export { joiner } from './join-texts.js';

/** @import { Block, Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** The text of a block, or a new paragraph below it (`continuation`). `value`: its words now, `changed` from the
 * `words` it was opened on. `tail`: what was written in paragraphs below it, and `lines`: refused with them once.
 * `advance`: Enter goes on, 'under' from the end of the words. `leads`: it leads into a paragraph below, as a heading
 * does, and `title` into the body of the article.
 * @typedef {{ field: string, value: string, changed: boolean, words: string, tail: string[], lines: boolean,
 *   advance: import('../canvas/text-edit-types.js').Advance, continuation: boolean, paragraph: boolean,
 *   leads: boolean, title: boolean }} Finished */

/** @param {Section} section @param {Block} now the block, as it is in `section` @param {Finished} text
 * @returns {{ ops: EditorOp[], ids: (string | undefined)[], first: Block | null | undefined, next: string,
 *   step: string, unseen: boolean }} `ids`: the block of each paragraph. `first`: the paragraph that stands there and
 *   Enter goes on to. `next`: where writing goes on. `step`: its name in the history. `unseen`: it takes the place of
 *   something the text didn't show */
export function textSteps(section, now, { field, value, changed, words, tail, lines, advance, continuation, paragraph,
  leads, title }) {
  const { id } = now, set = patchSet(now, field, value);
  /** @type {EditorOp[]} */ const ops = [];
  const unseen = !continuation && changed && replacesUnseen(now, set, words);
  if (!continuation && changed) ops.push({ op: 'patch-block', id, set });
  const paragraphs = continuation ? [value] : [];
  paragraphs.push(...tail.filter(Boolean));
  const first = !leads || !advance || paragraphs.length ? null
    : !title || advance === 'under' ? waiting(section, id)
    : section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1).find(b => b.type === 'paragraph');
  // Lines that were refused with their heading go in the text that waits there, as they do on a yes to it alone.
  const waits = leads && lines && paragraphs.length ? waiting(section, id) : null;
  if (waits) ops.push({ op: 'patch-block', id: waits.id, set: patchSet(waits, 'text', paragraphs.shift() ?? '') });
  const made = waits ? [waits.id] : [], under = waits?.id ?? id;
  const next = paragraphs.length ? insertParagraphs(section, under, paragraphs, ops) : first?.id ?? under;
  made.push(...ops.flatMap((op) => op.op === 'insert-after' ? [op.block.id] : []));
  const ids = [continuation ? made.shift() : id, ...tail.map((piece) => piece ? made.shift() : undefined)];
  if (first) ids.push(first.id);
  const step = tail.length && paragraph ? 'Split paragraph'
    : continuation || (tail.length && !changed) ? 'Added paragraph' : blockEditLabel(now, set);
  return { ops, ids, first, next, step, unseen };
}
