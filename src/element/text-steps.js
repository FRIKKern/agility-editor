// The step that puts a finished text in the page (canvas-writing.js): its words, and the paragraphs written below it.
import { blockEditLabel, patchSet, replacesUnseen } from '../core/block-content.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { storedWords } from '../model/word-keys.js';
import { insertParagraphs, waiting } from './new-paragraphs.js';

/** @import { Block, Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** The text of a block, or a new paragraph below it (`continuation`). `value`: its words now, `changed` from the
 * `words` it was opened on. `tail`: what was written in paragraphs below it, and `lines`: refused with them once.
 * `advance`: Enter goes on, 'under' from the end of the words. `leads`: it leads into a paragraph below, as a heading
 * does, and `title` into the body of the article. `marked`: the marks of `value` and of each in the tail, and `local`:
 * no app is asked about each step.
 * @typedef {{ field: string, value: string, changed: boolean, words: string, tail: string[], lines: boolean,
 *   advance: boolean | 'under', continuation: boolean, paragraph: boolean, leads: boolean, title: boolean,
 *   marked?: import('../canvas/marked-words.js').Marked, local: boolean
 * }} Finished */

/** Puts words with marks in block `now`, as the "Edit paragraph" form does: in its `content`, in place of plain words.
 * An app that is asked can't take a key away, so there they go where the document is already.
 * @param {Block} now @param {string} value the same words @param {import('../model/paragraph-runs.js').Run[]} runs
 * @param {boolean} local @param {EditorOp[]} ops @returns {string} the step's name in the history */
function putMarked(now, value, runs, local, ops) {
  const { id } = now, content = portableParagraph(runs), { key } = storedWords(now, 'text');
  if (!local) ops.push({ op: 'patch-block', id, set: { [now.text == null ? 'content' : 'text']: content } });
  else {
    // A name that was drawn as the words would be read out before them.
    if (key !== 'text' && key !== 'content') ops.push({ op: 'patch-block', id, set: patchSet(now, 'text', value) });
    ops.push(/** @type {any} */ ({ op: 'paragraph-content', id, set: { content } }));
  }
  return blockEditLabel(/** @type {Block} */ ({ ...now, text: undefined, content }));
}

/** @param {Section} section @param {Block} now the block, as it is in `section` @param {Finished} text
 * @returns {{ ops: EditorOp[], ids: (string | undefined)[], first: Block | null | undefined, next: string,
 *   step: string, unseen: boolean }} `ids`: the block of each paragraph. `first`: the paragraph that stands there and
 *   Enter goes on to. `next`: where writing goes on. `step`: its name in the history. `unseen`: it takes the place of
 *   something the text didn't show */
export function textSteps(section, now, { field, value, changed, words, tail, lines, advance, continuation, paragraph,
  leads, title, marked, local }) {
  const { id } = now, set = patchSet(now, field, value);
  /** @type {EditorOp[]} */ const ops = [];
  const own = continuation ? undefined : marked?.[0];
  const unseen = !continuation && changed && !own && replacesUnseen(now, set, words);
  let edited = '';
  if (!continuation && changed) {
    if (own) edited = putMarked(now, value, own, local, ops);
    else ops.push({ op: 'patch-block', id, set });
  }
  /** @type {(string | import('../model/paragraph-runs.js').Run[])[]} */
  const paragraphs = continuation ? [marked?.[0] ?? value] : [];
  tail.forEach((piece, i) => { if (piece) paragraphs.push(marked?.[i + 1] ?? piece); });
  const first = !leads || !advance || paragraphs.length ? null
    : !title || advance === 'under' ? waiting(section, id)
    : section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1).find(b => b.type === 'paragraph');
  // Lines that were refused with their heading go in the text that waits there, as they do on a yes to it alone.
  const waits = leads && lines && paragraphs.length ? waiting(section, id) : null;
  if (waits) {
    ops.push({ op: 'patch-block', id: waits.id, set: patchSet(waits, 'text', String(paragraphs.shift() ?? '')) });
  }
  const made = waits ? [waits.id] : [], under = waits?.id ?? id;
  const next = paragraphs.length ? insertParagraphs(section, under, paragraphs, ops) : first?.id ?? under;
  made.push(...ops.flatMap((op) => op.op === 'insert-after' ? [op.block.id] : []));
  const ids = [continuation ? made.shift() : id, ...tail.map((piece) => piece ? made.shift() : undefined)];
  if (first) ids.push(first.id);
  const step = tail.length && paragraph ? 'Split paragraph'
    : continuation || (tail.length && !changed) ? 'Added paragraph' : edited || blockEditLabel(now, set);
  return { ops, ids, first, next, step, unseen };
}
