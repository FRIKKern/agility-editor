// Put the caret back after Undo or Redo only when the text and place are certain. Redo of a palette text opens it
// even when Undo left no text open.
import { alike, changeEnd } from '../canvas/changed-words.js';
import { COMPOSING } from '../canvas/composing.js';
import { afterText } from '../canvas/end-text.js';
import { endForm } from '../canvas/open-form.js';
import { textField } from '../canvas/text-host.js';
import { canFocusCanvas, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { writesOn } from '../model/article.js';
import { askApp } from './app-undo.js';
import { noText } from './say-letters.js';
import { storedWords } from '../model/word-keys.js';
import { endAt } from '../ops/paragraph-edit.js';

/** @typedef {import('./controller.js').createController} Create */
/** @typedef {import('../model/types.js').Section | null} Page */
/** @typedef {(node: HTMLElement, key?: string, mode?: 'draft') => boolean} Open */
/** Where the author was: in the text of block `id`, or in a new paragraph below it, a `draft` with no block yet.
 * @typedef {{ box: HTMLTextAreaElement, id: string, draft: boolean, text: string, at: number, page: Page,
 *   pageNo: number, added?: string }} Place `pageNo` changes only on page replacement */

const blockOf = (/** @type {Page} */ page, /** @type {string} */ id) => page?.blocks.find((block) => block.id === id);
/** Whether `id` stood below `above` in `page` with nothing between them but what is gone in `now` too.
 * @param {Page} page @param {Page} now @param {string} above @param {string} id */
function rightBelow(page, now, above, id) {
  const ids = page?.blocks.map((block) => block.id) ?? [], from = ids.indexOf(above), to = ids.indexOf(id);
  return from >= 0 && from < to && !ids.slice(from + 1, to).some((between) => blockOf(now, between));
}
const textIn = (/** @type {HTMLElement} */ canvas) => /** @type {HTMLTextAreaElement | null} */ (
  deepActiveElement(canvas)?.closest('[data-slot="agility-text"]') ?? null);

/** The words of the one text of `block` that is written on the canvas, with the line ends its box gives them, so that
 * a place in them is a place in the box; null when it has none.
 * @param {import('../model/types.js').Block | undefined} block */
function wordsOf(block) {
  const field = textField(block);
  if (!block || !field || block.binding != null) return null;
  return storedWords(block, field).words?.replace(/\r\n?/g, '\n') ?? null;
}

/** A join can form a new character. @param {HTMLTextAreaElement} box @param {number} [at] */
function putCaret(box, at = box.selectionEnd) {
  const end = endAt(box.value, at);
  box.setSelectionRange(end, end);
}

/** @type {WeakMap<HTMLElement, () => void>} */ const afters = new WeakMap();
/** What follows on `canvas` when the caret was put back long after the answer: the author can have pressed in another
 * text by then (one-click.js). @param {HTMLElement} canvas @param {() => void} run */
export const afterBack = (canvas, run) => { afters.set(canvas, run); };

/** Takes one step back or forth, and puts the caret back into a text when it was in one.
 * @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {Open} open @param {'undo' | 'redo'} side
 * @param {boolean} [own] the app's own call: it isn't asked (app-undo.js) */
export function backToText(canvas, ctrl, open, side, own) {
  const asked = own ? undefined : askApp(canvas, ctrl, side);
  if (asked !== undefined) return asked;
  const box = textIn(canvas), editor = canvas.parentElement;
  const id = box?.closest('[data-slot="agility-block"]')?.getAttribute('data-block-id');
  const take = () => endForm(canvas) && ctrl[side]();
  const added = side === 'redo' ? ctrl.history().redoText() : undefined;
  if (!editor || (!added && (!box || !id))) return afterText(canvas, take);
  const pageNo = ctrl.history().page;
  const from = box && id ? { box, id, draft: box.hasAttribute('data-draft'), text: box.value,
    at: box.selectionEnd, page: ctrl.rawSection, pageNo, added } : { pageNo, added };
  const types = ['bp-agility:ops', 'bp-agility:error'];
  let begun = false, owed = false;
  const done = () => {
    for (const type of types) editor.removeEventListener(type, over);
    if (!owed) box?.removeEventListener('compositionend', composed);
  };
  /** Drawing waited for composition. Take over the letter after its last input, before the box sends back words
   * the step undid. If another letter has begun, wait for that one too. */
  const composed = () => setTimeout(() => {
    if (!owed || !box || box.hasAttribute(COMPOSING)) return;
    owed = false;
    done();
    // The author has left the text by now, and it has sent its words itself. Taken over too, they would be there twice.
    if (!box.isConnected || 'asks' in box.dataset) return;
    const { selected } = ctrl, at = deepActiveElement(canvas), left = at !== box;
    /** @type {any} */ (editor).refreshValues();
    goBack(canvas, ctrl, open, from, side);
    // Left, but not finished before the button is up again: the letter is taken over, and the author stays where they
    // went.
    const next = left && textIn(canvas);
    if (next && next !== at) stayAt(canvas, ctrl, next, at, selected);
    afters.get(canvas)?.();
  });
  // From now on, so that it comes before the drawing that waits for the letter (../canvas/composing.js).
  box?.addEventListener('compositionend', composed);
  /** `taken`: an Undo or Redo was. Without one the page has nothing to draw, and the composed word stays as it is. */
  const back = (taken = false) => {
    owed = taken && box?.isConnected && box.hasAttribute(COMPOSING);
    done();
    if (!owed && (taken || box)) goBack(canvas, ctrl, open, from, taken && side);
  };
  /** The step is through, or was refused. A text that is finished first has an answer of its own: if that is a no, the
   * text is still open with its words, and no step is taken. */
  const over = (/** @type {Event} */ ev) => {
    const refused = ev.type === types[1];
    if (!begun) {
      if (refused) done();
    } else if (refused || /** @type {CustomEvent} */ (ev).detail.history) back(!refused);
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
  if (!owed && !ctrl.busy()) back();
  return took;
}

/** The text that is certain, and the place in it. @param {Page} now @param {string | undefined} landed the block the
 * step chose @param {Place} from
 * @returns {{ id: string, place: number, mode?: 'draft', from?: number }[]} the first that opens counts */
function places(now, landed, { id, draft, text, at, page, added }) {
  const was = (/** @type {string} */ other) => wordsOf(blockOf(page, other));
  const own = wordsOf(blockOf(now, id)), below = blockOf(now, id)?.type === 'paragraph';
  /** @type {ReturnType<typeof places>} */ const found = [];
  const words = landed === undefined ? null : wordsOf(blockOf(now, landed));
  const isProse = landed !== undefined && blockOf(now, landed)?.type === 'paragraph';
  if (landed !== undefined && words !== null && (landed !== id || draft)) {
    const old = was(landed);
    // A paragraph that came: one that was split off is written from its start.
    if (!blockOf(page, landed)) {
      if (isProse || landed === added) found.push({ id: landed, place: was(id) === own ? words.length : 0 });
    }
    // The step changed its words. Where a split is joined again, that is where the two halves meet.
    else if (old !== null && old !== words) {
      found.push({ id: landed, place: own === null && words.startsWith(old) ? old.length : changeEnd(old, words) });
    // The author's own paragraph is gone: the one right above it, if the step went back to that. They didn't choose any
    // other, as one that was chosen when somebody else put the paragraph in.
    } else if (isProse && own === null && rightBelow(page, now, landed, id)) {
      found.push({ id: landed, place: words.length });
    }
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

/** The author has gone from `text` to `at`, with the blocks `selected`. The page was drawn since.
 * @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {HTMLElement} text @param {Element | null} at
 * @param {string[]} selected */
function stayAt(canvas, ctrl, text, at, selected) {
  if (ctrl.selected.join() !== selected.join()) ctrl.setSelection(selected);
  const id = at?.closest('[data-slot="agility-block"]')?.getAttribute('data-block-id');
  const node = /** @type {HTMLElement | null} */ (at?.isConnected || !id ? at : selectionFocusTarget(canvas, id, null));
  text.blur();
  node?.focus({ preventScroll: true });
}

/** The texts the page put the caret back in by itself, until the author presses in one or leaves it.
 * @type {WeakSet<Element>} */ const byPage = new WeakSet();
/** Whether the caret is in `box` only because an Undo or Redo was answered. The author may have clicked in another text
 * before that, which still waits (clicks-left.js). @param {Element} box */
export const putBack = (box) => byPage.has(box);

/** @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {Open} open
 * @param {Place | { pageNo: number, added?: string }} from @param {'undo' | 'redo' | '' | false} side the step taken */
function goBack(canvas, ctrl, open, from, side) {
  if (from.pageNo !== ctrl.history().page || textIn(canvas) || !canFocusCanvas(canvas)) return;
  const now = ctrl.rawSection, landed = ctrl.selected.length === 1 ? ctrl.selected[0] : undefined;
  const openIn = (/** @type {string} */ target, /** @type {'draft' | undefined} */ mode) => {
    if (ctrl.selected.length !== 1 || ctrl.selected[0] !== target) ctrl.focusBlock(target);
    const node = selectionFocusTarget(canvas, target, null);
    const next = node && open(node, '', mode) ? textIn(canvas) : null;
    if (next) {
      byPage.add(next);
      for (const type of ['pointerdown', 'blur']) next.addEventListener(type, () => { byPage.delete(next); });
    }
    return next;
  };
  if (!('box' in from)) {
    if (landed && landed === from.added) openIn(landed, undefined);
    return;
  }
  const { box, id, draft, text, at } = from;
  // Letters written while the step waited go on in their own text. The old box has nothing more to send.
  const { value } = box, { head, tail } = alike(text, value, at), letters = value.slice(head, value.length - tail);
  if (value !== text) {
    if (head + tail !== text.length || wordsOf(blockOf(now, id)) === null) { noText(canvas); return; }
    box.value = text;
    const next = openIn(id, draft ? 'draft' : undefined);
    if (!next) { box.value = value; return; }
    const place = draft ? 0 : changeEnd(text, next.value, at);
    next.setRangeText(letters, place, place, 'end');
    putCaret(next);
    const { Event } = /** @type {any} */ (canvas.ownerDocument.defaultView);
    next.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const kept = side && ctrl.history().caretAfter(side) || [];
  for (const { id: target, place, mode, from: start } of [kept, places(now, landed, from)].flat()) {
    const next = openIn(target, mode);
    if (!next) continue;
    // Sample words are marked, for the next letter to replace.
    if (start !== undefined) next.setSelectionRange(start, place);
    else if (next.selectionStart === next.selectionEnd) putCaret(next, place);
    return;
  }
  noText(canvas);
}
