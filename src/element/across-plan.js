// What a key does to words that are marked over several texts (select-across.js), as one step. What is marked goes, and
// what stands in its place, if anything, comes between the rest of the first text and the rest of the last. The first
// keeps its block and its kind. Everything from the first to the last must be a text that can go without anything going
// that wasn't marked. Otherwise nothing is changed, and the author is told why: words that were joined round a picture
// would move past it, and nobody asked for that.
import { placeKept } from '../canvas/caret-at.js';
import { cleanText } from '../canvas/clean-text.js';
import { NO } from '../canvas/refused-text.js';
import { textField } from '../canvas/text-host.js';
import { patchSet, replacesUnseen } from '../core/block-content.js';
import { paragraphWords } from '../model/block-words.js';
import { mayBeEmpty, sampleOf, titleOf } from '../model/new-page.js';
import { after, nextTo, onlyWords, takeRows, wordsOf, written } from './join-plan.js';
import { insertParagraphs } from './new-paragraphs.js';

/** @import { Block, Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** What is marked. `raw`: the words of the open text, which the drag began in, before letter `at`. `far`: the other
 * texts, the nearest first, and `down` if they stand below. `to`: the letter it ends before in the last of them, in the
 * `words` that are drawn there. Without `at` all of that text is marked. `page` and `ids`: how the page was, and what
 * was marked, as the author saw it last.
 * @typedef {{ raw: string, at: number, far: string[], down: boolean, to?: { at?: number, words: string },
 *   seen: { page?: object | null, ids: string } }} Marking */
/** `pieces`: the paragraphs that are left, as the open text shows them until the app has answered, and the caret before
 * letter `place` in the last. `rest`: the same without what was written. `mode`: a new paragraph is next, below `to`.
 * `step`: its name in the history.
 * @typedef {Omit<import('./join-plan.js').Join, 'ids'> & { pieces: string[], place: number, rest: string,
 *   mode?: 'draft', step: string, ids: (string | undefined)[] }} Across */

/** The texts that can go, or take other words, and where they keep them. In a list nothing else is written. */
const FIELD = /** @type {Record<string, string>} */ ({ __proto__: null, heading: 'heading', paragraph: 'text',
  quote: 'quote', list: '' });
/** What a block can have that is no words, and goes with it when all its words do. */
const LOOKS = /^(id|type|align|level|anchor|tone|ordered|start|task|items|heading|text|content)$/;
const oneLine = (/** @type {string} */ words) => words.replace(/\s+/g, ' ').trim();

/** Whether all the words a block holds are those that are drawn. @param {Block} block */
function allShown({ heading, text, content }) {
  const held = [heading, text, content].filter((value) => value != null)
    .map((value) => oneLine(paragraphWords({ type: 'paragraph', text: value }) ?? `${value}`));
  return new Set(held.filter(Boolean)).size < 2;
}
/** Whether a block has no more than its words, and how they look. @param {Block} block @returns {boolean} */
function noMore(block) {
  return Object.entries(block).every(([key, value]) => value == null || LOOKS.test(key))
    && [block.items ?? []].flat().every((/** @type {any} */ item) => typeof item !== 'object' || Array.isArray(item)
      || (item && (item.text == null || item.content == null) && [item.children ?? []].flat().every(
        (/** @type {any} */ list) => list?.type === 'list' && noMore(list))));
}
/** Whether other words can be written in the block. @param {Block} block */
const takes = (block) => !!FIELD[block.type] && (block.type === 'heading' || block.heading == null);

/** Why a block can't be among what goes, by what it is; '' if it can. @param {Block} block
 * @param {(id: string) => boolean} isOpen */
function shut(block, isOpen) {
  if (block.binding != null) return 'filled';
  if (block.type === 'figure' || block.type === 'image') return 'picture';
  if (block.type === 'action') return 'button';
  return FIELD[block.type] === undefined ? 'other' : isOpen(block.id) ? 'unsaved' : '';
}

/** The blocks from the first text to the last, with the empty paragraphs between them, which nobody could mark. Each
 * stands right below the one before it, in one column. @param {Section} page @param {string} frame
 * @param {string[]} ids @param {(id: string) => boolean} isOpen @returns {Block[] | string} why not */
function column(page, frame, ids, isOpen) {
  const block = (/** @type {string} */ id) => page.blocks.find((each) => each.id === id);
  const first = block(ids[0]), wide = page.layout?.frames?.wide && frame !== 'wide';
  if (!first) return 'changed';
  const all = [first];
  for (const id of ids.slice(1)) {
    while (all[all.length - 1].id !== id) {
      const upper = all[all.length - 1].id, near = nextTo(page, frame, upper, 'below'), next = near && block(near.id);
      if (!near || !next) return 'column';
      const blank = textField(next) && !wordsOf(next).trim() && onlyWords(next) && !sampleOf(page, next.id);
      if (next.id !== id && !blank) return shut(next, isOpen) || 'column';
      const other = wide ? nextTo(page, 'wide', upper, 'below') : near;
      if (!near.near || !other?.near || other.id !== near.id) return 'column';
      all.push(next);
    }
  }
  return all;
}

/** What isn't marked of the text at the other end, '' if all of it is. null: where the letter is can't be told.
 * @param {Block | undefined} block @param {Marking} marking */
function restOf(block, { down, to }) {
  if (!block || to?.at === undefined) return '';
  const stored = wordsOf(block), at = textField(block) ? placeKept(to.words, to.at, stored, true) : undefined;
  return at === undefined ? null : (down ? stored.slice(at) : stored.slice(0, at)).replace(/\r\n?/g, '\n');
}

/** @param {Section} section @param {string} frame @param {import('./join-plan.js').Open} open @param {Marking} marking
 * @param {string[]} lines what stands in its place: '' for nothing, and each after the first is a paragraph
 * @param {(id: string) => boolean} isOpen whether another text is open in a block, as one that was refused
 * @returns {Across | string} why it can't be (across-keys.js) */
export function acrossPlan(section, frame, open, marking, lines, isOpen) {
  const { raw, at, far, down } = marking, { multiline } = open;
  const { own, me, hidden, ops, page, typed } = written(section, open, raw);
  if (hidden) return 'hidden';
  // Nothing is written in the new paragraph, so it is no text yet.
  const fresh = open.continuation && !own, ids = fresh ? [...far] : [me, ...far];
  if (!down) ids.reverse();
  const all = ids.length ? column(page, frame, ids, isOpen) : 'column';
  if (typeof all === 'string') return all;
  for (const block of all) {
    const why = shut(block, isOpen);
    if (why) return why;
  }
  const rest = restOf(all.find(({ id }) => id === far[far.length - 1]), marking), same = raw === open.words;
  if (rest === null) return 'marked';
  // A space written where the marking begins or ends stays.
  const mine = fresh ? '' : down ? same ? raw.slice(0, at) : cleanText(`${raw.slice(0, at)}x`, multiline).slice(0, -1)
    : same ? raw.slice(at) : cleanText(`x${raw.slice(at)}`, multiline).slice(1);
  const [top, low] = down ? [mine, rest] : [rest, mine], [first] = all, last = all[all.length - 1];
  const keep = takes(first) ? first : takes(last) ? last : undefined;
  for (const block of all) {
    const stays = (block === first && !!top.trim()) || (block === last && !!low.trim());
    if (!stays && !allShown(block)) return 'hidden';
    if (block === keep) continue;
    if (titleOf(page)?.id === block.id) return 'title';
    if (stays ? !onlyWords(block) : !noMore(block)) return 'more';
  }

  const flat = (/** @type {string} */ words) => keep?.type === 'heading' ? words.replace(/\s*\n\s*/g, ' ') : words;
  const more = lines.length > 1, end = lines[lines.length - 1];
  let pieces = more ? [flat(top) + flat(lines[0]), ...lines.slice(1, -1), end + low]
    : [flat(top) + flat(end) + flat(low)];
  let place = more ? end.length : flat(top).length + flat(end).length;
  // No empty paragraph is made over the words.
  if (pieces.length > 1 && !pieces[0].trim()) pieces.shift();
  if (pieces.length === 1 && !top.trim()) {
    const words = pieces[0].trimStart();
    place = Math.max(0, place - pieces[0].length + words.length);
    pieces = [words];
  }
  /** @type {Block | undefined} */ let stay = keep;
  let to = keep?.id ?? '', mode = /** @type {'draft' | undefined} */ (undefined);
  if (!pieces.some((words) => words.trim())) {
    [pieces, place] = [[''], 0];
    if (!keep || !mayBeEmpty(page, keep.id)) {
      if (keep && titleOf(page)?.id === keep.id) return 'title';
      if (keep && !noMore(keep)) return 'more';
      // All of it goes, and the next letter begins a new paragraph in its place.
      const up = nextTo(page, frame, first.id, 'above'), above = page.blocks.find(({ id }) => id === up?.id);
      if (up?.near && above && above.binding == null && textField(above) && !isOpen(above.id)) {
        [to, mode] = [above.id, 'draft'];
      }
      stay = undefined;
    }
  } else if (!stay) return 'other';

  /** @type {EditorOp[]} */ const step = [];
  const words = pieces.length > 1 ? cleanText(pieces[0], true) : pieces[0];
  const tail = pieces.slice(1).map((piece) => cleanText(piece, true)).filter(Boolean);
  try {
    if (stay && (!textField(stay) || words !== wordsOf(stay))) {
      const set = patchSet(stay, FIELD[stay.type], words);
      if ((stay === first ? top : low).trim() && replacesUnseen(stay, set, wordsOf(stay))) return 'hidden';
      step.push({ op: 'patch-block', id: stay.id, set });
    }
    if (pieces.length > 1 && !tail.length) mode = 'draft';
    if (stay && tail.length) to = insertParagraphs(page, stay.id, tail, step);
    // With no text above for a new paragraph to stand under, an empty one is made.
    if (!stay && !mode) to = insertParagraphs(page, last.id, [''], step);
    const made = step.flatMap((op) => op.op === 'insert-after' ? [op.block.id] : []);
    let now = after(page, step);
    for (const block of all) {
      if (block === stay) continue;
      const gone = /** @type {EditorOp} */ ({ op: 'remove-block', id: block.id }), next = after(now, [gone]);
      const rows = stay && all.indexOf(stay) < all.indexOf(block) ? takeRows(now, next, to, block.id) : [];
      step.push(gone, ...rows);
      now = after(next, rows);
    }
    const caret = mode ? 0 : pieces.length > 1 ? cleanText(pieces[pieces.length - 1], true, place).length : place;
    return { ops: [...ops, ...step], typed, to, at: caret, front: '', rest: top + low, pieces, place, mode,
      step: `${lines.join('') ? 'Replaced' : 'Deleted'} selected text`, ids: stay ? [stay.id, ...made] : made, caret: {
        undo: fresh ? { id: me, place: 0, mode: 'draft' }
          : { id: me, place: same ? at : cleanText(raw, multiline, at).length },
        redo: { id: to, place: caret, mode } } };
  } catch (error) {
    return /** @type {any} */ (error).code === 'invalid' ? 'rule' : NO;
  }
}
