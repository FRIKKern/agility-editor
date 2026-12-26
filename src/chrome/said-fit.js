// How words are written in the bar's place for them (said-place.js), in the room there is. Each message brings its own
// short form from where it is written; no rule works one out from the text.
import { byTouch } from '../canvas/hands.js';
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** How to show words. `shown`: what stands on the screen, where that is less than what is read out. `short` says the
 * same in fewer words, for little room, and never leaves out what happened or what the author must do. `keys`: the
 * words after what happened are about keys, and by touch `touch` stands for them, or else `short`. `beside`: it never
 * waits for lost words to be read, but stands beside them (said-order.js). `whole`: an error with its reason. Nothing
 * stands for it, and it takes the room it needs: in Agility's own row, under it (said-hang.js). `lost`: what it quotes
 * are the author's own words, and they stand nowhere now.
 * @typedef {{ shown?: string, short?: string, keys?: boolean, touch?: string, beside?: boolean,
 *   whole?: boolean, lost?: boolean }} Fewer */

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

/** `text` with every block's name, in quotes, cut to at most `most` words. `last`: they are the author's own words, and
 * the last ones stay, which are the new. @param {string} text @param {number} most @param {boolean} last */
const cut = (text, most, last) => text.replace(/“([^“”]*)”/g, (whole, /** @type {string} */ name) => {
  const words = name.split(' ');
  return words.length <= most ? whole : last ? `“…${words.slice(-most).join(' ')}”`
    : `“${words.slice(0, most).join(' ').replace(/[.,:;…]+$/, '')}…”`;
});

/** The author's own lost words are not cut when no quote has more words than this: no rule can tell which of them
 * matters. */
const WHOLE = 12;
/** Whether each quote in `text` is so short. Between words there can be more than one space, and tabs and line breaks.
 * What stands between words from two places (“ … ”) is no word.
 * @param {string} text */
const isFew = (text) => [...text.matchAll(/“([^“”]*)”/g)]
  .every(([, name]) => name.split(/[\s\x85]+/).filter((word) => word && word !== '…').length <= WHOLE);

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
 * @param {HTMLElement} node @param {string} full @param {Fewer} fewer @param {number} free
 * @param {boolean} cuts false: nothing in quotes is cut either @param {boolean} own `short` quotes only the author's
 * words: the reason in `full` goes before any of them, and then, if they are many, the first of them
 * @returns {boolean} whether it has room */
function fitWords(node, full, fewer, free, cuts, own) {
  const touch = forTouch(node.ownerDocument, full, fewer), text = touch || full;
  const { shown = text, short = '', whole = false } = touch ? {} : fewer, last = own && !!short;
  const cutsAny = cuts && !(last && isFew(short));
  if (whole) {
    write(node, text, shown);
    return true;
  }
  const fits = (/** @type {string} */ words) => { write(node, text, words);
    // Too high, or, kept on one line (writing-page.css), too wide.
    return node.offsetHeight <= free + 1 && !(node.scrollWidth > node.clientWidth); };
  for (const words of short ? [shown, short] : [shown]) {
    if (fits(words)) return true;
    if (!cutsAny || (last && words !== short)) continue;
    const names = [...words.matchAll(/“([^“”]*)”/g)].map(([, name]) => name.split(' ').length);
    for (let most = Math.max(0, ...names) - 1; most > 0; most--) if (fits(cut(words, most, last))) return true;
  }
  write(node, text, cutsAny ? cut(short || shown, 5, last) : short || shown);
  return false;
}

/** Fits what `part` says to the room it is shown in. `hold` is the place for messages, and `row` says that it stands
 * in the row at the top of Agility's own page: there a message that `hangs` has all the width under the row. What
 * became of the author's own words (`data-words`, `lost`) hangs too without room in the row, and is never cut there. In
 * an app's bar only many of them are.
 * @param {import('./said-place.js').Part} part @param {HTMLElement} hold @param {boolean} row @param {boolean} hangs */
export function fitPart(part, hold, row, hangs) {
  const { nodes: [node], fewer, given, last } = part;
  hold.toggleAttribute('data-hang', hangs); // said-hang.js looks again at what is written
  if (!last || !(node.offsetHeight > 0)) return;
  const own = node.hasAttribute('data-words') || !!fewer?.lost, kept = row && own;
  const fit = () => {
    const free = parseFloat(hold.ownerDocument.defaultView?.getComputedStyle(hold).minHeight ?? '') || 0;
    return fitWords(node, given ?? last, fewer ?? { short: shortOf(last) }, free, !kept, own);
  };
  if (!fit() && kept && !hangs) {
    hold.toggleAttribute('data-hang', true);
    fit();
  }
  part.last = node.textContent ?? '';
}
