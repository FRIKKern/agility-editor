// How words are written in the bar's place for them (said-place.js), in the room there is. Each message brings its own
// short form from where it is written; no rule works one out from the text.
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** How to show words. `shown`: what stands on the screen, where that is less than what is read out. `short` says the
 * same in fewer words, for little room, and never leaves out what happened or what the author must do. `keys`: the
 * words after what happened are about keys, and by touch only `short` is shown, or nothing.
 * @typedef {{ shown?: string, short?: string, keys?: boolean }} Fewer */

/** @type {Map<string, string>} */
const shorts = new Map();

/** `text` as it is, with what stands for it where there is little room. For words that are put straight into an element
 * of the page. @param {string} text @param {string} short */
export function withShort(text, short) {
  shorts.set(text, short);
  return text;
}
export const shortOf = (/** @type {string} */ text) => shorts.get(text) ?? '';

/** Whether the author works by touch, where advice about keys is of no use. @param {Document} doc */
export const byTouch = (doc) => doc.defaultView?.matchMedia?.('(hover: none)').matches ?? false;

/** `text` with every block's name, in quotes, cut to at most `most` words. @param {string} text @param {number} most */
const cut = (text, most) => text.replace(/“([^“”]*)”/g, (whole, /** @type {string} */ name) => {
  const words = name.split(' ');
  return words.length > most ? `“${words.slice(0, most).join(' ').replace(/[.,:;…]+$/, '')}…”` : whole;
});

/** `text` in `node`, drawn as `words`. The whole text stays there, without room, and layout.css draws the shorter one.
 * @param {HTMLElement} node @param {string} text @param {string} [words] */
export function write(node, text, words = text) {
  node.textContent = text;
  node.toggleAttribute('data-said', words !== text);
  if (words === text) return;
  const whole = node.ownerDocument.createElement('span');
  whole.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
  whole.textContent = text;
  node.replaceChildren(whole);
  node.dataset.said = words;
}

/** Writes `text` in at most `free` px. Too long, `short` stands for it, and in either the names of blocks may lose
 * whole words. What is still too long takes the lines it needs: nothing else is ever cut.
 * @param {HTMLElement} node @param {string} text @param {Fewer} fewer @param {number} free */
export function fitWords(node, text, { shown = text, short = '', keys = false }, free) {
  const fits = (/** @type {string} */ words) => { write(node, text, words); return node.offsetHeight <= free + 1; };
  for (const words of !short ? [shown] : keys && byTouch(node.ownerDocument) ? [short] : [shown, short]) {
    if (fits(words)) return;
    const names = [...words.matchAll(/“([^“”]*)”/g)].map(([, name]) => name.split(' ').length);
    for (let most = Math.max(0, ...names) - 1; most > 0; most--) if (fits(cut(words, most))) return;
  }
  write(node, text, cut(short || shown, 5));
}
