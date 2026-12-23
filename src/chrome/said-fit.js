// How words are written in the bar's place for them (said-place.js), in the room there is. Each message brings its own
// short form from where it is written; no rule works one out from the text.
import { byTouch } from '../canvas/hands.js';
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** How to show words. `shown`: what stands on the screen, where that is less than what is read out. `short` says the
 * same in fewer words, for little room, and never leaves out what happened or what the author must do. `keys`: the
 * words after what happened are about keys, and by touch `touch` stands for them, or else `short`.
 * @typedef {{ shown?: string, short?: string, keys?: boolean, touch?: string }} Fewer */

/** @type {Map<string, string>} */
const shorts = new Map();

/** `text` as it is, with what stands for it where there is little room. For words that are put straight into an element
 * of the page. @param {string} text @param {string} short */
export function withShort(text, short) {
  shorts.set(text, short);
  return text;
}
export const shortOf = (/** @type {string} */ text) => shorts.get(text) ?? '';

/** What `text` is to an author by touch, on the screen and read out: nothing about keys. Else ''.
 * @param {Document} doc @param {string} text @param {Fewer} [fewer] */
export const forTouch = (doc, text, { keys, touch, short } = {}) => keys && byTouch(doc) ? touch || short || text : '';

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

/** Writes `full` in at most `free` px, or by touch what stands for it there, with nothing about keys beside it. Too
 * long, `short` stands for it, and in either the names of blocks may lose whole words. What is still too long takes
 * the lines it needs: nothing else is ever cut.
 * @param {HTMLElement} node @param {string} full @param {Fewer} fewer @param {number} free */
function fitAlone(node, full, fewer, free) {
  const touch = forTouch(node.ownerDocument, full, fewer), text = touch || full;
  const { shown = text, short = '' } = touch ? {} : fewer;
  const fits = (/** @type {string} */ words) => { write(node, text, words); return node.offsetHeight <= free + 1; };
  for (const words of short ? [shown, short] : [shown]) {
    if (fits(words)) return;
    const names = [...words.matchAll(/“([^“”]*)”/g)].map(([, name]) => name.split(' ').length);
    for (let most = Math.max(0, ...names) - 1; most > 0; most--) if (fits(cut(words, most))) return;
  }
  write(node, text, cut(short || shown, 5));
}

/** The same with what may stand beside the words, marked `data-beside`: only where both have room on one line.
 * @param {HTMLElement} node @param {string} full @param {Fewer} fewer @param {number} free */
export function fitWords(node, full, fewer, free) {
  const next = /** @type {HTMLElement | null} */ (node.nextElementSibling);
  const beside = next?.hasAttribute('data-beside') ? next : null;
  if (beside) beside.style.display = '';
  fitAlone(node, full, fewer, free);
  // A BarkUI button has no box of its own: what is drawn is the part inside it.
  const drawn = beside?.firstElementChild ?? beside;
  if (!beside || !drawn || drawn.getBoundingClientRect().top < node.getBoundingClientRect().bottom) return;
  beside.style.display = 'none';
  fitAlone(node, full, fewer, free);
}
