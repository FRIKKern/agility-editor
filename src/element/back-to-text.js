// Undo and Redo end an open text, since the page is drawn again. The author goes on writing, so the caret goes back
// into a text once the step is through, but only when it is certain which text and which place: letters in the wrong
// place are worse than none. Else the focus is on the block, as when no text was open.
import { afterText } from '../canvas/end-text.js';
import { endForm } from '../canvas/open-form.js';
import { textField } from '../canvas/text-host.js';
import { canFocusCanvas, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { writesOn } from '../model/article.js';
import { noText } from './say-letters.js';
import { actionWords, blockWords, figureCaption } from '../model/block-words.js';

/** @typedef {import('./controller.js').createController} Create */
/** @typedef {import('../model/types.js').Section | null} Page */
/** @typedef {(node: HTMLElement, key?: string, mode?: 'draft') => boolean} Open */
/** Where the author was: in the text of block `id`, or in a new paragraph below it, a `draft` with no block yet.
 * @typedef {{ box: HTMLTextAreaElement, id: string, draft: boolean, text: string, at: number, page: Page,
 *   pageNo: number }} Place `pageNo`: a new number only when the page is replaced */

const blockOf = (/** @type {Page} */ page, /** @type {string} */ id) => page?.blocks.find((block) => block.id === id);
/** Whether `id` stood below `above` in `page` with nothing between them but what is gone in `now` too.
 * @param {Page} page @param {Page} now @param {string} above @param {string} id */
function rightBelow(page, now, above, id) {
  const ids = page?.blocks.map((block) => block.id) ?? [], from = ids.indexOf(above), to = ids.indexOf(id);
  return from >= 0 && from < to && !ids.slice(from + 1, to).some((between) => blockOf(now, between));
}
const textIn = (/** @type {HTMLElement} */ canvas) => /** @type {HTMLTextAreaElement | null} */ (
  deepActiveElement(canvas)?.closest('[data-slot="agility-text"]') ?? null);

/** The words of the one text of `block` that is written on the canvas; null when it has none.
 * @param {import('../model/types.js').Block | undefined} block */
function wordsOf(block) {
  const field = textField(block);
  if (!block || !field || block.binding != null) return null;
  return String((field === 'caption' ? figureCaption(block) : field === 'label' ? actionWords(block)
    : field === 'quote' ? blockWords(block)?.text : block[field]) ?? '');
}

/** What `was` and `now` have alike before and after what is changed between them. @param {string} was
 * @param {string} now @param {number} [at] the caret in `was`. In "a b c" that becomes "a c" either space can have
 *   gone, and then the caret tells: it stood right after the change. */
export function alike(was, now, at = -1) {
  const place = at + now.length - was.length, from = Math.min(at, place);
  if (from >= 0 && was.slice(0, from) === now.slice(0, from) && was.slice(at) === now.slice(place)) {
    return { head: from, tail: was.length - at };
  }
  const most = Math.min(was.length, now.length);
  let head = 0, tail = 0;
  while (head < most && was[head] === now[head]) head++;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return { head, tail };
}

/** Where `now` was changed from `was`: right after what came in, or where something went.
 * @param {string} was @param {string} now @param {number} [at] */
export const changeEnd = (was, now, at) => now.length - alike(was, now, at).tail;

/** Takes one step back or forth, and puts the caret back into a text when it was in one.
 * @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {Open} open @param {'undo' | 'redo'} side */
export function backToText(canvas, ctrl, open, side) {
  const box = textIn(canvas), editor = canvas.parentElement;
  const id = box?.closest('[data-slot="agility-block"]')?.getAttribute('data-block-id');
  const take = () => endForm(canvas) && ctrl[side]();
  if (!box || !id || !editor) return afterText(canvas, take);
  /** @type {Place} */ const from = { box, id, draft: box.hasAttribute('data-draft'), text: box.value,
    at: box.selectionEnd, page: ctrl.rawSection, pageNo: ctrl.history().page };
  const types = ['bp-agility:ops', 'bp-agility:error'];
  let begun = false;
  const done = () => { for (const type of types) editor.removeEventListener(type, over); };
  const back = () => { done(); goBack(canvas, ctrl, open, from); };
  /** The step is through, or was refused. A text that is finished first has an answer of its own: if that is a no, the
   * text is still open with its words, and no step is taken. */
  const over = (/** @type {Event} */ ev) => {
    const refused = ev.type === types[1];
    if (!begun) { if (refused) done(); } else if (refused || /** @type {CustomEvent} */ (ev).detail.history) back();
  };
  // Before the page says what was undone: that is the last word, not how the text ends.
  for (const type of types) editor.addEventListener(type, over);
  const took = afterText(canvas, () => {
    begun = true;
    const step = take();
    if (!step) back(); // there was none to take
    return step;
  });
  // No step was needed: the text got back the words it had.
  if (!ctrl.busy()) back();
  return took;
}

/** The text that is certain, and the place in it. @param {Page} now @param {string | undefined} landed the block the
 * step chose @param {Place} from
 * @returns {{ id: string, place: number, mode?: 'draft' }[]} the first that opens counts */
function places(now, landed, { id, draft, text, at, page }) {
  const was = (/** @type {string} */ other) => wordsOf(blockOf(page, other));
  const own = wordsOf(blockOf(now, id)), below = blockOf(now, id)?.type === 'paragraph';
  /** @type {ReturnType<typeof places>} */ const found = [];
  const words = landed === undefined ? null : wordsOf(blockOf(now, landed));
  const isProse = landed !== undefined && blockOf(now, landed)?.type === 'paragraph';
  if (landed !== undefined && words !== null && (landed !== id || draft)) {
    const old = was(landed);
    // A paragraph that came: one that was split off is written from its start.
    if (!blockOf(page, landed)) { if (isProse) found.push({ id: landed, place: was(id) === own ? words.length : 0 }); }
    // The step changed its words. Where a split is joined again, that is where the two halves meet.
    else if (old !== null && old !== words) {
      found.push({ id: landed, place: own === null && words.startsWith(old) ? old.length : changeEnd(old, words) });
    // The author's own paragraph is gone: the one above it, which the step went back to.
    } else if (isProse && own === null) found.push({ id: landed, place: words.length });
    // What the author wrote in right below a heading, a picture or a button is gone, a paragraph or anything else with
    // words: a new paragraph there, where writing goes on below it. Both halves of a split can have gone in one step.
    else if (own === null && blockOf(now, landed)?.type !== 'quote' && rightBelow(page, now, landed, id)
      && now && writesOn(now, landed)) found.push({ id: landed, place: 0, mode: 'draft' });
  }
  // A new paragraph whose words were taken back: the end of the one above. One without words, or below anything else,
  // is opened again as it was.
  if (own !== null && draft) {
    found.push(text.trim() && below ? { id, place: own.length } : { id, place: 0, mode: 'draft' });
  }
  if (own !== null && !draft) found.push({ id, place: changeEnd(text, own, at) });
  return found;
}

/** @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {Open} open @param {Place} from */
function goBack(canvas, ctrl, open, from) {
  const { box, id, draft, text, at, pageNo } = from;
  // Another page, an open text, or focus that has gone on to something else.
  if (pageNo !== ctrl.history().page || textIn(canvas) || !canFocusCanvas(canvas)) return;
  const now = ctrl.rawSection, landed = ctrl.selected.length === 1 ? ctrl.selected[0] : undefined;
  const openIn = (/** @type {string} */ target, /** @type {'draft' | undefined} */ mode) => {
    if (ctrl.selected.length !== 1 || ctrl.selected[0] !== target) ctrl.focusBlock(target);
    const node = selectionFocusTarget(canvas, target, null);
    return node && open(node, '', mode) ? textIn(canvas) : null;
  };
  // Letters written while the step waited for its answer. They go on in the text they were written in, and the box they
  // are in has nothing more to put in the page. Where that text is gone, it says so itself.
  const { value } = box, { head, tail } = alike(text, value, at), letters = value.slice(head, value.length - tail);
  if (value !== text) {
    if (head + tail !== text.length || wordsOf(blockOf(now, id)) === null) return;
    box.value = text;
    const next = openIn(id, draft ? 'draft' : undefined);
    if (!next) { box.value = value; return; }
    const place = draft ? 0 : changeEnd(text, next.value, at);
    next.setRangeText(letters, place, place, 'end');
    const { Event } = /** @type {any} */ (canvas.ownerDocument.defaultView);
    next.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  for (const { id: target, place, mode } of places(now, landed, from)) {
    const next = openIn(target, mode);
    if (!next) continue;
    // Sample words are marked, for the next letter to replace.
    if (next.selectionStart === next.selectionEnd) next.setSelectionRange(place, place);
    return;
  }
  noText(canvas);
}
