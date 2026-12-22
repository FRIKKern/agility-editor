// How words are written in the bar's place for them (said-place.js), in the room there is. Each message brings its own
// short form from where it is written; no rule works one out from the text.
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

/** Whether each page was last used by touch. @type {WeakMap<Document, boolean>} */
const touched = new WeakMap();
/** Whether the author works by touch, where advice about keys is of no use: what they used last, not how wide the page
 * is. Before they have used anything, whether the device has a mouse. @param {Document} doc */
export const byTouch = (doc) => touched.get(doc) ?? doc.defaultView?.matchMedia?.('(hover: none)').matches ?? false;

// A keyboard on the screen sends keys too, but only into a field, and it has none of these.
const REAL = /^(Escape|Tab|Alt|Control|Meta|F\d+)$/, FIELD = 'input, textarea, [contenteditable]';

/** Follows what the author uses, and calls `changed` when it turns from touch to keys or mouse, or back.
 * @param {Document} doc @param {() => void} changed @returns {() => void} stops it */
export function followHands(doc, changed) {
  const win = doc.defaultView;
  let was = byTouch(doc);
  const use = (/** @type {Event} */ event) => {
    const { key, pointerType, altKey, ctrlKey, metaKey } = /** @type {KeyboardEvent & PointerEvent} */ (event);
    const at = /** @type {Element | undefined} */ (event.composedPath()[0]);
    if (event.type === 'keydown' && !REAL.test(key) && !altKey && !ctrlKey && !metaKey
      && (at?.closest?.(FIELD) || key === 'Unidentified')) return;
    const now = event.type === 'pointerdown' && pointerType !== 'mouse';
    touched.set(doc, now);
    if (now !== was) changed();
    was = now;
  };
  for (const type of ['pointerdown', 'keydown']) win?.addEventListener?.(type, use, true);
  return () => { for (const type of ['pointerdown', 'keydown']) win?.removeEventListener?.(type, use, true); };
}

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

/** Writes `text` in at most `free` px. Too long, `short` stands for it, and in either the names of blocks may lose
 * whole words. What is still too long takes the lines it needs: nothing else is ever cut.
 * @param {HTMLElement} node @param {string} text @param {Fewer} fewer @param {number} free */
export function fitWords(node, text, fewer, free) {
  const { shown = text, short = '' } = fewer, touch = forTouch(node.ownerDocument, text, fewer);
  const fits = (/** @type {string} */ words) => { write(node, text, words); return node.offsetHeight <= free + 1; };
  for (const words of touch ? [touch] : short ? [shown, short] : [shown]) {
    if (fits(words)) return;
    const names = [...words.matchAll(/“([^“”]*)”/g)].map(([, name]) => name.split(' ').length);
    for (let most = Math.max(0, ...names) - 1; most > 0; most--) if (fits(cut(words, most))) return;
  }
  write(node, text, cut(touch || short || shown, 5));
}
