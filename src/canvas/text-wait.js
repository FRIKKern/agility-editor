// A step that the host answers takes a while (docs/TEXT-OWNER.md, rules 1 and 2). Meanwhile the author may write on
// after what was sent, in the same box, and nowhere else. The box is the only memory: a blank line ends a paragraph
// there, and only finished paragraphs are sent. So what is on its way and what may change never mix.
import { COMPOSING } from './composing.js';

export const BREAK = '\n\n';
/** What the author did while the box waited: finished a paragraph, pressed Escape, or went elsewhere.
 * @typedef {'' | 'enter' | 'escape' | 'left'} Wish */
/** What was written after the sent words, to go on in the next box.
 * @typedef {{ value: string, start: number, end: number, wish: Wish, focus: boolean }} Kept */

/** @param {string} value */
export const paragraphsIn = (value) => value.split(BREAK).filter((each) => each.trim());
/** Where the paragraph with the caret starts: all before it is finished. @param {string} value @param {number} caret */
export function startOf(value, caret) {
  const at = caret < BREAK.length ? -1 : value.lastIndexOf(BREAK, caret - BREAK.length);
  return at < 0 ? 0 : at + BREAK.length;
}

/** Keeps the words of `box` that are on their way as they were sent. `tell` says so when the author tries.
 * @param {HTMLTextAreaElement} box @param {() => void} tell */
export function sentWords(box, tell) {
  /** @type {string | null} */ let sent = null;
  let grows = false, last = '', caret = 0;
  const after = (/** @type {number} */ from) => sent === null || (grows && from >= sent.length);
  /** @param {InputEvent} ev */
  const allows = ({ inputType = '' }) => {
    const { selectionStart: from, selectionEnd: to, value } = box;
    if (sent === null || /^history/.test(inputType)) return sent === null;
    // Deleting a word or a line stops at its start. Where only blanks stand between, it could go on into what was sent.
    const back = from === to && /Backward$/.test(inputType);
    return after(back && (inputType === 'deleteContentBackward' || !value.slice(sent.length, from).trim())
      ? from - 1 : from);
  };
  box.addEventListener('beforeinput', (ev) => {
    caret = box.selectionStart;
    if (allows(ev)) return;
    ev.preventDefault();
    tell();
  });
  // Whatever else changes a text, such as an input method that can't be stopped: the sent words are put back.
  box.addEventListener('input', () => {
    if (sent !== null && !(grows ? box.value.startsWith(sent) : box.value === sent)) {
      box.value = last;
      box.setSelectionRange(caret, caret);
      tell();
    }
    last = box.value;
  });
  return {
    after,
    /** @param {string} words @param {boolean} on whether the author may write on after them */
    hold(words, on) { sent = words; grows = on; last = box.value; },
    release() { sent = null; },
  };
}

/** Lets an answer change the canvas, once a letter that is being composed is finished.
 * @param {HTMLElement} canvas @param {(texts: boolean) => void} answer `texts`: whether a text is open */
export function lettersFirst(canvas, answer) {
  const composing = canvas.querySelector(`[${COMPOSING}]`);
  if (!composing) return answer(Boolean(canvas.querySelector('[data-slot="agility-text"]')));
  composing.addEventListener('compositionend', () => setTimeout(() => lettersFirst(canvas, answer)), { once: true });
}
