// A step that the host answers takes a while. The author writes on in the open box meanwhile, and the box is the only
// memory (docs/TEXT-OWNER.md, rules 1 and 2): Enter makes a line break there. When the answer is here, what comes after
// the words that were sent goes on in the next box. Once the author has asked to finish, all of it is one step, each
// line a paragraph.
import { COMPOSING } from './composing.js';

/** What the author has asked for while the box waits.
 * @typedef {{ how: 'enter' | 'leave' | 'remove', refocus?: boolean }} Wish */
/** What is in a box, to go on in another one. `several`: each line is a paragraph, but `head`, the first one, keeps the
 * line breaks it had. `focus`: left out, the box takes the caret when its block has it.
 * @typedef {{ value: string, start: number, end: number, several: boolean, head: string, wish: Wish | null,
 *   focus?: boolean }} Kept */

/** @param {string} value @param {boolean} several @param {string} head @returns {string[]} */
export function paragraphsIn(value, several, head) {
  if (!several) return [value];
  const kept = head && value.startsWith(`${head}\n`) ? head : '';
  return kept ? [kept, ...value.slice(kept.length + 1).split('\n')] : value.split('\n');
}

/** Where a paragraph stands: what is before and after it, and how many paragraphs with words come first. `blank`: it
 * had no words itself. @typedef {{ before: string, after: string, count: number, blank: boolean }} Place */

/** The place of the paragraph at `caret`. @param {string[]} all @param {number} caret @returns {Place} */
export function placeOf(all, caret) {
  let from = 0, count = 0, i = 0;
  while (i < all.length - 1 && caret > from + all[i].length) {
    if (all[i].trim()) count++;
    from += all[i++].length + 1;
  }
  const value = all.join('\n'), to = from + all[i].length;
  return { before: value.slice(0, from), after: value.slice(to), count, blank: !all[i].trim() };
}

/** The words of `box` that are on their way, and where the author writes on meanwhile.
 * @param {HTMLTextAreaElement} box @param {(text: string) => string} say */
export function sentWords(box, say) {
  /** @type {string[]} what may be more than one paragraph */ let many = [];
  /** @type {Place | null} */ let place = null;
  /** Whether words may change there. Of several paragraphs on their way, only the first one that is changed. */
  const free = (/** @type {number} */ from, /** @type {number} */ to) => {
    if (many.filter((each) => each.trim()).length < 2) return true; // changed words then stay in this box
    place ??= placeOf(many, from);
    if (from >= place.before.length && to <= box.value.length - place.after.length) return true;
    say('These words are being saved. Change them in a moment.');
    return false;
  };
  box.addEventListener('beforeinput', (ev) => {
    const { selectionStart: from, selectionEnd: to } = box, back = /Backward/.test(ev.inputType) && from === to;
    const on = /Forward/.test(ev.inputType) && from === to;
    if (!free(from - Number(back), to + Number(on))) ev.preventDefault();
  });
  return {
    free,
    /** @param {string[]} all if there are several @param {string | null} before what the next one comes after */
    send(all, before) {
      many = all;
      place = before === null || all.length ? null : { before, after: '', count: 1, blank: true };
    },
    /** What goes on in another box after the answer. Nothing when words that were sent have changed, or the caret is
     * back among them: then all of it stays. `gone`: the paragraph is deleted.
     * @param {Kept} now @param {boolean} here @param {boolean} gone
     * `lines`: whether each line of what stays is a paragraph.
     * @returns {{ rest: Kept | null, place: Place | null, lines: boolean }} */
    rest(now, here, gone) {
      if (many.length && here) place ??= placeOf(many, now.start);
      const lines = place !== null || many.length > 0;
      const { before = '', after = '' } = place ?? {}, { value } = now, to = value.length - after.length;
      const goes = place && value.startsWith(before) && value.endsWith(after) && to >= before.length
        && (many.length || now.start >= before.length);
      if (!goes && !gone) return { rest: null, place, lines };
      const at = (/** @type {number} */ caret) => Math.max(0, caret - before.length);
      return { place, lines, rest: { ...now, value: value.slice(before.length, to), start: at(now.start),
        end: at(now.end), head: '' } };
    },
  };
}

/** `take` is called before an answer to another step changes the canvas: what it returns puts the box back afterwards.
 * @type {WeakMap<Element, () => (() => void) | null>} */
export const openTexts = new WeakMap();

/** Lets an answer change the canvas. Every box that isn't its own stays as it is, and it waits for a letter that is
 * being composed. @param {HTMLElement} canvas @param {(texts: boolean) => void} answer `texts`: whether one is open */
export function keepTexts(canvas, answer) {
  const composing = canvas.querySelector(`[${COMPOSING}]`);
  if (composing) {
    const later = () => { setTimeout(() => keepTexts(canvas, answer)); };
    composing.addEventListener('compositionend', later, { once: true });
    return;
  }
  const back = [...canvas.querySelectorAll('[data-slot="agility-text"]')].map((box) => openTexts.get(box)?.());
  try { answer(back.length > 0); } finally { for (const put of back) put?.(); }
}
