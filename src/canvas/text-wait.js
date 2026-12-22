// A step that the host answers takes a while. The author writes on in the open box meanwhile, and the box is the only
// memory (docs/TEXT-OWNER.md, rules 1 and 2): Enter makes a line break there. When the answer is here, what comes after
// the words that were sent goes on in the next box. Once the author has asked to finish, all of it is one step, each
// line a paragraph.
import { COMPOSING } from './composing.js';

/** What the author has asked for while the box waits. @typedef {{ how: 'enter' | 'leave' | 'remove', refocus?: boolean }} Wish */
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

/** Where the paragraph at `caret` stands: what is before and after it, and how many paragraphs with words come first.
 * @param {string[]} all @param {number} caret */
export function placeOf(all, caret) {
  let from = 0, count = 0, i = 0;
  while (i < all.length - 1 && caret > from + all[i].length) {
    if (all[i].trim()) count++;
    from += all[i++].length + 1;
  }
  const value = all.join('\n'), to = from + all[i].length;
  return { before: value.slice(0, from), after: value.slice(to), count, blank: !all[i].trim() };
}

/** Enter at `from`: where the caret goes when the next paragraph is there already without words, -1 when the words before
 * it on the line are missing, so that nothing ends there, else 0. @param {string} value @param {number} from */
export function enterAt(value, from) {
  const [line = ''] = value.slice(value.lastIndexOf('\n', from - 1) + 1, from).split('\n').slice(-1);
  if (!line.trim()) return -1;
  return /^\n[^\S\n]*(\n|$)/.test(value.slice(from)) ? from + 1 : 0;
}

/** What a key does in a box that waits: '' leaves it to the browser. @param {KeyboardEvent} ev
 * @param {import('./text-box.js').TextEdit} edit @returns {'' | 'enter' | 'leave'} */
export function waitingKey(ev, { multiline, paragraph, title }) {
  const enter = ev.key === 'Enter' && !ev.altKey;
  if (ev.key === 'Escape' || (enter && (ev.metaKey || ev.ctrlKey))) return 'leave';
  if (!enter || ev.shiftKey || (multiline && !paragraph)) return '';
  return paragraph || title ? 'enter' : 'leave';
}

/** `take` is called before an answer to another step changes the canvas: what it returns puts the box back afterwards.
 * @type {WeakMap<Element, () => (() => void) | null>} */
export const openTexts = new WeakMap();

/** Lets an answer change the canvas. Every box that isn't its own stays as it is, and it waits for a letter that is
 * being composed. @param {HTMLElement} canvas @param {() => void} answer */
export function keepTexts(canvas, answer) {
  const composing = canvas.querySelector(`[${COMPOSING}]`);
  if (composing) {
    const later = () => { setTimeout(() => keepTexts(canvas, answer)); };
    composing.addEventListener('compositionend', later, { once: true });
    return;
  }
  const back = [...canvas.querySelectorAll('[data-slot="agility-text"]')].map((box) => openTexts.get(box)?.());
  try { answer(); } finally { for (const put of back) put?.(); }
}
