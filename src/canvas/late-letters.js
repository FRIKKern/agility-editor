// An app that is asked about each step (`accept`) can take its time. A text that was finished stays open until the
// answer comes, and takes letters all the while: they are in it, where the author sees them. After Enter they stand on
// a line of their own, below the words that are on their way. On a yes the text that opens next starts with them; after
// Escape, or Ctrl/Cmd+Enter, that is the same text again. On a no they stay in the text, with the words that weren't
// taken. The words that are on their way can't be changed before that: a key that would is held, and that is said.
import { deepActiveElement } from './canvas-focus.js';
import { alike } from './changed-words.js';
import { COMPOSING } from './composing.js';

/** What stands in the text that goes on. `was`: as the step was sent, `text`: now. `cuts`: where the author pressed
 * Enter once more. `done`: they finished it too. `left`: they have gone on to something else.
 * @typedef {{ was: string, text: string, from: number, to: number, cuts: number[], done: boolean,
 *   left: boolean, box?: HTMLTextAreaElement, base?: number }} Late `box`: where it stood, from letter `base` */
/** `pieces`: the paragraphs that were sent, as they were written. `advance`: writing goes on below them, or in the
 * last one if there are more. `caret`: where in that one. `goesOn`: Enter gives a new paragraph. `held`: says that a
 * key did nothing, or nothing to the `words` on their way.
 * @typedef {{ pieces: string[], advance: boolean, caret: number, multiline: boolean, goesOn: boolean,
 *   held: (words?: boolean) => void }} Sent */

/** Whether the key puts something in. @param {KeyboardEvent} ev */
const writes = (ev) => ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph')) ? /^v$/i.test(ev.key)
  : ev.keyCode === 229 || [...ev.key].length === 1 || /^(Enter|Dead|Process)$/.test(ev.key);

/** @param {HTMLTextAreaElement} box @param {Sent} sent */
export function lateLetters(box, { pieces, advance, caret, multiline, goesOn, held }) {
  const raw = box.value, { selectionStart, selectionEnd } = box, below = advance && !!raw.trim();
  const was = pieces.length > 1 ? pieces[pieces.length - 1] : below ? '' : raw;
  const head = pieces.length > 1 || below ? `${pieces.slice(0, pieces.length - 1 || 1).join('\n')}\n` : '';
  /** @type {number[]} */ const cuts = [];
  let limit = head.length, shown = head + was, done = false, back = false, left = false;
  if (shown !== raw) box.value = shown;
  if (head) box.setSelectionRange(limit + caret, limit + caret);
  box.dataset.asks = '';
  const composing = () => box.isConnected && box.hasAttribute(COMPOSING);
  /** As it was written last, where the page has let go of the box, as for another layout. */
  const words = () => box.isConnected ? box.value : shown;
  const written = () => !!cuts.length || composing() || words() !== head + was;
  // The next text opens with the caret first in it. Here it can stand further in.
  const touched = () => done || back || written() || (advance && pieces.length > 1 && box.selectionStart > head.length);

  /** Nothing over the last line is changed, by whatever key or menu: what was taken there is put back, with all that
   * was marked along with it, and that is said. What was written there goes below it. */
  function tidy() {
    if (composing() || !box.isConnected) return;
    if (!box.value.startsWith(shown.slice(0, limit))) {
      const { value } = box, same = alike(shown, value);
      const letters = value.slice(same.head, value.length - same.tail), at = limit + letters.length;
      box.value = shown.slice(0, limit) + letters + shown.slice(limit);
      box.setSelectionRange(at, at);
      if (same.head + same.tail < shown.length) held(true);
    }
    shown = box.value;
  }
  const typed = () => { done = false; tidy(); };
  /** Pressed in the text again: the author goes on in it, also one that Escape finished. */
  const pressed = () => { done = false; back = !advance; };
  // A page that is drawn anew takes the box away, and the author hasn't gone anywhere.
  const leaves = () => queueMicrotask(() => {
    if (!box.isConnected || deepActiveElement(box) === box || box.ownerDocument.hasFocus?.() === false) return;
    left = true;
    back = false;
  });
  const returns = () => { left = false; };
  box.addEventListener('input', typed);
  box.addEventListener('compositionend', tidy);
  box.addEventListener('pointerdown', pressed);
  box.addEventListener('blur', leaves);
  box.addEventListener('focus', returns);
  function stop() {
    delete box.dataset.asks;
    box.removeEventListener('input', typed);
    box.removeEventListener('compositionend', tidy);
    box.removeEventListener('pointerdown', pressed);
    box.removeEventListener('blur', leaves);
    box.removeEventListener('focus', returns);
  }

  /** Enter, which waits with its line. @param {KeyboardEvent} ev */
  function enter(ev) {
    const { value, selectionStart, selectionEnd } = box, lines = multiline || limit > 0;
    if (ev.altKey) return;
    if (ev.repeat) { ev.preventDefault(); return; }
    if (ev.metaKey || ev.ctrlKey || !(lines || goesOn)) {
      ev.preventDefault();
      done = written();
      return;
    }
    if (lines && (ev.shiftKey || selectionStart !== selectionEnd || !(goesOn || limit))) return;
    ev.preventDefault();
    const at = lines ? selectionStart : value.length;
    if (!value.slice(limit, at).trim()) { held(); return; }
    box.setRangeText('\n', at, at, 'end');
    box.setSelectionRange(at + 1, at + 1);
    limit = at + 1;
    shown = box.value;
    cuts.push(at);
    const { Event } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }

  return {
    touched,
    /** @param {KeyboardEvent} ev */
    key(ev) {
      const { selectionStart: from, selectionEnd: to } = box;
      if (from < limit && writes(ev)) {
        const at = Math.max(limit, to);
        box.setSelectionRange(at, at);
        if (from !== to) held(true);
      }
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Enter') enter(ev);
      else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        done = written();
      } else if (/^(Backspace|Delete)$/.test(ev.key) && (limit
        ? ev.key === 'Backspace' && box.selectionStart === limit && box.selectionEnd === limit : !touched())) {
        ev.preventDefault();
        held();
      }
    },
    /** The app said no. @returns {{ words: string, place: [number, number] }} what stays, and where the caret is */
    refused() {
      const more = written();
      stop();
      if (more) return { words: words(), place: [box.selectionStart, box.selectionEnd] };
      if (box.value !== raw) box.value = raw;
      return { words: raw, place: [selectionStart, selectionEnd] };
    },
    /** The app said yes, and a letter that was being composed is finished. What is written since, if anything is.
     * @param {() => void} draw draws the page, which waited for the letter @returns {Promise<Late | null>} */
    async taken(draw) {
      /** Whether a letter was begun, and the author is still there. Given up, it was writing all the same. */
      let begun = false;
      if (composing()) {
        await new Promise((well) => {
          // Another page in its place ends it with a blur only.
          for (const type of ['compositionend', 'blur']) {
            box.addEventListener(type, () => {
              begun ||= type === 'compositionend';
              setTimeout(well);
            }, { once: true, capture: true });
          }
        });
        begun &&= !left; // leaving ends the letter too
        draw();
      }
      tidy();
      const base = head.length, late = begun || touched();
      stop();
      return !late ? null : { was, text: words().slice(base), from: Math.max(0, box.selectionStart - base),
        to: Math.max(0, box.selectionEnd - base), cuts: cuts.map((at) => at - base), done, left, box, base };
    },
  };
}

/** Puts what was written late in the text that opened for it, and says how it was to go on.
 * @param {HTMLTextAreaElement} box @param {Late} late @param {boolean} same whether the text opened on the words it
 *   had as the step was sent. Else only the letters go in, where the caret is or in place of what is marked
 * @returns {{ pieces: string[], caret: number }} its paragraphs, the last without words when none are written in it
 *   yet, and the place of the caret in that one */
export function takeUp(box, { was, text, from, to, cuts }, same) {
  let shift = 0;
  if (same) box.value = text;
  else {
    const { head, tail } = alike(was, text), letters = text.slice(head, text.length - tail);
    const start = box.selectionStart, inside = (/** @type {number} */ at) =>
      start + Math.min(Math.max(at - head, 0), letters.length);
    box.setRangeText(letters, start, box.selectionEnd, 'end');
    [shift, from, to] = [start - head, inside(from), inside(to)];
  }
  box.setSelectionRange(from, to);
  const { Event } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
  box.dispatchEvent(new Event('input', { bubbles: true }));
  let last = 0;
  const pieces = cuts.map((at) => box.value.slice(last, (last = at + shift + 1) - 1));
  pieces.push(box.value.slice(last));
  return { pieces, caret: Math.max(0, from - last) };
}

// Where the words of an open text are once it is finished. One text can become several paragraphs, a new paragraph gets
// a block of its own, and what was written late goes on in a text that opens for it. A click in the text before that
// has its place among its words, and is followed from there, never by where it was on the screen.

/** @typedef {HTMLTextAreaElement} Box */
/** `pieces`: the paragraphs it became, as they were written, and the block of each in `ids`, and of an empty line below
 * them, if it has one. From letter `base` the words went on in the text `next`.
 * @typedef {{ pieces: string[], ids: (string | undefined)[], base: number, next?: Box }} Went */
/** @type {WeakMap<Box, Went>} */ const went = new WeakMap();

/** @param {Box} box @param {string[]} pieces @param {(string | undefined)[]} ids */
export const sentAs = (box, pieces, ids) => { went.set(box, { pieces, ids, base: Infinity }); };

/** The words from letter `base` stand in `next` now. @param {Box} box @param {number} base @param {Box} next */
export function goesOnIn(box, base, next) {
  went.set(box, { pieces: [], ids: [], ...went.get(box), base, next });
}

/** Where letter `at` of `words`, as they stood in `box`, is now: in a text that is open still, or in a block, which is
 * undefined if there is none for it. Without `at` it is in one of them, and nobody knows where.
 * @param {Box} box @param {number} at @param {string} words
 * @returns {{ box?: Box, id?: string, at?: number, words: string }} */
export function placeNow(box, at, words) {
  for (let to = went.get(box); to; to = went.get(box)) {
    const { pieces, ids, base, next } = to;
    if (next && at >= base) {
      [box, at, words] = [next, at - base, words.slice(base)];
      continue;
    }
    const all = pieces.join('\n');
    // The empty line below them, where nothing was written.
    if (at > all.length && words.startsWith(`${all}\n`)) return { id: ids[pieces.length], words };
    if (words !== all && !words.startsWith(`${all}\n`)) return { id: ids[pieces.length - 1], words };
    let from = 0, i = 0;
    while (at > from + pieces[i].length) from += pieces[i++].length + 1;
    return { id: ids[i], at: at - from, words: pieces[i] };
  }
  return { box: box.isConnected ? box : undefined, at, words };
}
