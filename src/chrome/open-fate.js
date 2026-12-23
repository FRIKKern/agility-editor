// An open text on the canvas when another page takes its place: it is kept (../element/recovered-text.js), so it is not
// among the words that are lost (lost-words.js).
import { hasNewWords } from '../canvas/text-box.js';

const BOX = '[data-slot="agility-text"]';
/** Whether a text on the canvas is open with words the page hasn't got. @param {Element} el */
export const openText = (el) => [.../** @type {NodeListOf<HTMLTextAreaElement>} */ (el.querySelectorAll(BOX))]
  .some(hasNewWords);

/** An open text the author is still in is finished first, as when it is left. Then what is said of it holds: it is in
 * the page, or it stays open with the reason. @param {Element | null | undefined} el @param {() => void} then */
export function finishText(el, then) {
  const box = /** @type {HTMLElement | null} */ (el?.ownerDocument?.activeElement ?? null);
  if (!box?.matches?.(BOX) || !el?.contains(box)) return then();
  box.blur();
  setTimeout(then);
}
