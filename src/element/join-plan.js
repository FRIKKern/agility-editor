// Backspace before the first letter of a text joins it to the one right above it in its column, and Delete after the
// last letter does the same from there. The upper text keeps its block and its kind, and gets the words of the lower
// one right after its own. Where more than a line would go with it nothing is joined: every word stays, and the author
// is told why.
import { cleanText } from '../canvas/clean-text.js';
import { canvasRows } from '../canvas/frames.js';
import { textField } from '../canvas/text-host.js';
import { blockEditLabel, patchSet, replacesUnseen, storedWords } from '../core/block-content.js';
import { canJoinRight } from '../core/doc-flow.js';
import { sampleOf, titleOf } from '../model/new-page.js';
import { frameAt } from '../model/place.js';
import { NO } from '../canvas/refused-text.js';
import { insertParagraphs } from './new-paragraphs.js';
import { applyEditorOp } from './proof.js';

/** @import { Area, Block, Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @typedef {'above' | 'below'} Side */
/** The open text: `words` is what it opened on, and a `continuation` is a new paragraph below block `id`.
 * @typedef {{ id: string, field: string, words: string, multiline: boolean, continuation: boolean }} Open */
/** `front` and `rest`: the words of the other text, before and after those of this one. `at`: where they meet in block
 * `to`, and `other` is the block of that text. `typed`: the first ops, which store what the author had
 * written. They are a step of their own.
 * @typedef {{ ops: EditorOp[], to: string, other?: string, at: number, front: string, rest: string,
 *   typed?: { count: number, label: string, id: string }, caret: import('./editor-history.js').Carets }} Join */

/** Why two texts aren't joined, and in fewer words. @type {Record<string, (side: Side) => [string, string]>} */
export const WHY = {
  other: (side) => [`the block ${side} isn’t a text that can be written in here`, 'that is no text'],
  filled: (side) => [`the text ${side} is filled from a field. See Details`, 'filled from a field'],
  marked: (side) => [`the text ${side} has formatting or links`, 'it has formatting or links'],
  more: () => ['the lower text has more than its words, and that would be lost', 'more than words would be lost'],
  hidden: () => ['the upper text has words or formatting that the page doesn’t show', 'hidden words would be lost'],
  column: () => ['the two texts don’t stand in one column', 'not in one column'],
  unsaved: (side) => [`the text ${side} has words that aren’t saved yet`, 'the other text isn’t saved yet'],
  rule: () => ['the lower text is used by a layout rule', 'a layout rule uses it'],
};
/** @param {string} why a key of `WHY`, or the reason itself @param {Side} side @returns {[string, string]} */
export const notJoined = (why, side) => /** @type {[string, string]} */ (
  (WHY[why]?.(side) ?? [why, why.split(',')[0]]).map((reason) => `Not joined: ${reason}.`));

/** @param {Area} a @param {Area} b */
const sameColumns = (a, b) => a[1] < b[3] && b[1] < a[3];
/** @param {Area} a @param {Area} b */
const sameRows = (a, b) => a[0] < b[2] && b[0] < a[2];

/** What stands right above or below block `id` in `frame`. `near`: the two make one column, with nothing beside either
 * of them in it. @param {Section} section @param {string} frame @param {string} id @param {Side} side */
function nextTo(section, frame, id, side) {
  const { rows } = canvasRows(section, frame, frameAt(section, frame)?.cols ?? 1);
  const boxes = section.blocks.map((block, i) => ({ id: block.id, area: rows[i].area }));
  const me = boxes.find((box) => box.id === id)?.area, up = side === 'above';
  if (!me) return null;
  const [next] = boxes.filter(({ area }) => sameColumns(area, me) && (up ? area[2] <= me[0] : area[0] >= me[2]))
    .sort((a, b) => up ? b.area[2] - a.area[2] : a.area[0] - b.area[0]);
  if (!next) return null;
  const a = next.area, [upper, lower] = up ? [a, me] : [me, a];
  /** @type {Area} */ const both = [upper[0], Math.min(a[1], me[1]), lower[2], Math.max(a[3], me[3])];
  const within = [a, me].some((area) => area[1] === both[1] && area[3] === both[3]);
  return { id: next.id, near: within && !boxes.some(({ id: other, area }) => other !== id && other !== next.id
    && sameColumns(area, both) && sameRows(area, both)) };
}

/** @param {Block} block */
const wordsOf = (block) => storedWords(block, textField(block) ?? '').words ?? '';
/** Whether the block is no more than its words. @param {Block} block */
function onlyWords(block) {
  const words = wordsOf(block);
  const same = Array.isArray(block.content) && !replacesUnseen(block, { content: '' }, words);
  return canJoinRight(same ? { ...block, content: null } : block, words);
}

/** The rows of the lower text that something beside it still covers are the upper one's now, so that no hole is left
 * below its words, and no other block moves. `next`: the page without the lower text.
 * @param {Section} section @param {Section} next @param {string} upper @param {string} lower @returns {EditorOp[]} */
function takeRows(section, next, upper, lower) {
  return Object.entries(section.layout?.frames ?? {}).flatMap(([frame, { places = {} }]) => {
    const areas = (/** @type {Section} */ page) => new Map(Object.entries(page.layout.frames[frame].places ?? {})
      .map(([id, { area }]) => [id, area]));
    const was = areas(section), now = areas(next), a = was.get(upper), b = was.get(lower), top = now.get(upper);
    if (!places || !a || !b || !top || a[2] !== b[0]) return [];
    const others = [...was].filter(([id]) => id !== upper && id !== lower).map(([, area]) => area);
    let rows = 0;
    for (let row = b[0]; row < b[2]; row++) if (others.some((area) => area[0] <= row && row < area[2])) rows++;
    /** @type {Area} */ const area = [top[0], top[1], top[2] + rows, top[3]];
    const free = ![...now].some(([id, other]) => id !== upper && sameColumns(other, area) && sameRows(other, area));
    return rows && free ? [{ op: 'place', frame, id: upper, area }] : [];
  });
}

/** @param {Section} section @param {string} frame @param {Open} open @param {string} raw the words in its box
 * @param {Side} side
 * @returns {Join | string | null} why it can't be: a key of `WHY`. null: there is nothing to join it with */
export function joinPlan(section, frame, { id, field, words, multiline, continuation }, raw, side) {
  const own = cleanText(raw, multiline), up = side === 'above';
  const typed = own && (continuation || own !== cleanText(words, multiline));
  /** @type {EditorOp[]} */ const ops = [];
  let me = id, label = 'Added paragraph', page = section;
  const run = (/** @type {EditorOp[]} */ more) => {
    for (const op of more) page = /** @type {Section} */ (applyEditorOp(page, op, true).section);
  };
  const block = (/** @type {string} */ of) => /** @type {Block} */ (page.blocks.find((each) => each.id === of));
  if (typed && continuation) me = insertParagraphs(section, id, [own], ops);
  else if (typed) {
    const set = patchSet(block(id), field, own);
    if (replacesUnseen(block(id), set, words)) return up ? 'more' : 'hidden';
    label = blockEditLabel(block(id), set);
    ops.push({ op: 'patch-block', id, set });
  }
  run(ops);
  const first = ops.length ? { count: ops.length, label, id: me } : undefined;
  const near = nextTo(page, frame, me, side);
  if (!near) return null;
  const upper = block(up ? near.id : me), lower = block(up ? me : near.id), other = block(near.id);
  // The title stays the title, and a text that waits for its first words has none to join.
  if (titleOf(page)?.id === lower.id || sampleOf(page, lower.id)) return null;
  if (other.binding != null) return 'filled';
  const on = textField(other);
  if (!on && ['heading', 'paragraph', 'quote'].includes(other.type)) return 'marked';
  if (on !== 'heading' && on !== 'text' && on !== 'quote') return 'other';
  const wide = section.layout?.frames?.wide && frame !== 'wide' ? nextTo(page, 'wide', me, side) : near;
  if (!near.near || !wide?.near || wide.id !== near.id) return 'column';
  const theirs = wordsOf(other).replace(/\r\n?/g, '\n');
  // An empty line of its own, not in the page yet, just closes.
  if (continuation && !own) {
    return up ? null : { ops, to: near.id, other: near.id, at: 0, front: '', rest: '', caret: undefined };
  }
  // A space written where the two meet stays.
  const mine = !own ? '' : raw === words ? raw
    : up ? cleanText(`x${raw}`, multiline).slice(1) : cleanText(`${raw}x`, multiline).slice(0, -1);
  const top = up ? theirs : mine, heading = textField(upper) === 'heading';
  const low = heading ? (up ? mine : theirs).replace(/\s*\n\s*/g, ' ') : up ? mine : theirs;
  const undo = { id: me, place: up ? 0 : own.length };
  const from = page;
  try {
    // An empty line goes, and the text below it stays as it is.
    if (!top.trim() && upper.type === 'paragraph' && low && (lower.type !== 'paragraph' || !onlyWords(lower))) {
      if (!onlyWords(upper)) return 'hidden';
      const gone = /** @type {EditorOp} */ ({ op: 'remove-block', id: upper.id });
      run([gone]);
      return { ops: [...ops, gone], typed: first, to: lower.id, other: near.id, at: 0, front: '',
        rest: up ? '' : low, caret: { undo, redo: { id: lower.id, place: 0 } } };
    }
    if (!onlyWords(lower)) return 'more';
    const set = patchSet(upper, textField(upper) ?? '', top + low);
    if (low && replacesUnseen(upper, set, top)) return 'hidden';
    /** @type {EditorOp[]} */ const join = low ? [{ op: 'patch-block', id: upper.id, set }] : [];
    join.push({ op: 'remove-block', id: lower.id });
    run(join);
    join.push(...takeRows(from, page, upper.id, lower.id));
    return { ops: [...ops, ...join], typed: first, to: upper.id, other: near.id, at: top.length,
      front: up ? top : '', rest: up ? '' : low, caret: { undo, redo: { id: upper.id, place: top.length } } };
  } catch (error) {
    return /** @type {any} */ (error).code === 'invalid' ? 'rule' : NO;
  }
}
