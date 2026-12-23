// What becomes of words that aren't in the page yet when another page takes its place: Load the newer version and Reset
// say it before the author chooses. An open text is kept (../element/recovered-text.js). The others are lost.
import { hasNewWords } from '../canvas/text-box.js';
import { HOLDS_CHANGES } from './standalone-save-state.js';

const LOST = 'The words in a form or field you haven’t applied will be lost. This can’t be undone.';
const KEPT = 'The text you have open isn’t lost: it will be in Recovered text.';

/** Whether a text on the canvas is open with words the page hasn't got. @param {Element | null | undefined} el */
export const openText = (el) => Boolean(/** @type {any} */ (el)?.[HOLDS_CHANGES]?.('text')
  && [.../** @type {NodeListOf<HTMLTextAreaElement>} */ (el?.querySelectorAll?.('[data-slot="agility-text"]') ?? [])]
    .some(hasNewWords));

/** An open text the author is still in is finished first, as when it is left. Then what is said of it holds: it is in
 * the page, or it stays open with the reason. @param {Element | null | undefined} el @param {() => void} then */
export function finishText(el, then) {
  const box = /** @type {HTMLElement | null} */ (el?.ownerDocument?.activeElement ?? null);
  if (!box?.matches?.('[data-slot="agility-text"]') || !el?.contains(box)) return then();
  box.blur();
  setTimeout(then);
}

/** '' when there are none. @param {Element | null | undefined} el
 * @param {boolean} [text] only of an open text on the canvas */
export const fateOf = (el, text = false) => [
  !text && /** @type {any} */ (el)?.[HOLDS_CHANGES]?.('rest') && LOST, openText(el) && KEPT].filter(Boolean).join(' ');
