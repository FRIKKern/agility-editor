// What is marked over several texts of one column (../element/select-across.js): which texts stand there, how they are
// marked, and the words in them. A browser marks letters in one text box only, and the words on the canvas can't be
// marked by it, so the editor draws it all with one highlight (`::highlight(agility)` in ../chrome/layout.css).
import { alike } from './changed-words.js';
import { canvasBlocks } from './roving.js';
import { textHost } from './text-host.js';

const NAME = 'agility', TEXT = '[data-slot="agility-text"]';

/** A text in the column: the element its words are in, and its block. `own`: it is the open one, drawn by its stand-in.
 * @typedef {{ id: string, host: HTMLElement, own: boolean }} Part */
/** One end of what is marked. Without `at` all of that text is: where a letter is can be told in plain words only, so
 * not in a list, or among words in italics (caret-at.js).
 * @typedef {{ part: Part, at?: number }} End */

/** The highlights of the page, or nothing in a browser that has none. @param {HTMLElement} canvas */
const marksOf = (canvas) => {
  const win = /** @type {any} */ (canvas.ownerDocument.defaultView);
  return win?.Highlight && win.CSS?.highlights ? win.CSS.highlights : undefined;
};
/** @param {HTMLElement} canvas */
export const canMark = (canvas) => !!marksOf(canvas);
/** @param {HTMLElement} canvas @param {Range[]} ranges */
export function mark(canvas, ranges) {
  const win = /** @type {any} */ (canvas.ownerDocument.defaultView);
  marksOf(canvas)?.set(NAME, new win.Highlight(...ranges));
}
/** @param {HTMLElement} canvas */
export const unmark = (canvas) => { marksOf(canvas)?.delete(NAME); };

/** The words of `box`, set as it sets them, to be drawn where it is. Letters in a text box can't be highlighted.
 * @param {HTMLTextAreaElement} box */
export function standIn(box) {
  const copy = box.ownerDocument.createElement('span');
  copy.dir = box.dir;
  copy.setAttribute('aria-hidden', 'true');
  copy.style.cssText = `${box.style.cssText};position:absolute;white-space:pre-wrap;overflow-wrap:break-word;`
    + 'pointer-events:none';
  putOver(copy, box);
  return copy;
}

/** Keeps it over the box, with its words, whatever was drawn or changed since.
 * @param {HTMLElement} copy @param {HTMLTextAreaElement} box */
export function putOver(copy, box) {
  if (copy.textContent !== box.value) copy.textContent = box.value;
  if (copy.nextSibling !== box) box.before(copy);
  const width = `${box.offsetWidth}px`;
  if (copy.style.width !== width) copy.style.width = width;
  const from = box.getBoundingClientRect(), to = copy.getBoundingClientRect();
  const x = from.left - to.left, y = from.top - to.top;
  if (Math.abs(x) < 0.1 && Math.abs(y) < 0.1) return;
  const [left = 0, top = 0] = copy.style.translate.split(' ').map((each) => parseFloat(each) || 0);
  copy.style.translate = `${left + x}px ${top + y}px`;
}

/** The texts that are drawn one under another where the open one is, as they are read. A picture is none, nor is
 * another text that is open: its letters can't be highlighted.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box the open text @param {HTMLElement} shown what draws it
 * @returns {Part[]} */
export function column(canvas, box, shown) {
  const { left, right, top } = shown.getBoundingClientRect(), middle = (left + right) / 2;
  /** @type {(Part & { top: number })[]} */ const parts = [];
  for (const node of canvasBlocks(canvas)) {
    const id = node.dataset.blockId ?? '', own = node.contains(box);
    // A new paragraph stands in the block above it, which has its own words.
    const host = own && !('draft' in box.dataset) ? null : textHost(node);
    if (host && host.localName !== 'figure' && host.textContent?.trim() && !host.querySelector(TEXT)) {
      const at = host.getBoundingClientRect();
      if (at.height > 0 && at.left <= middle && at.right >= middle) parts.push({ id, host, own: false, top: at.top });
    }
    if (own) parts.push({ id, host: shown, own: true, top });
  }
  return parts.sort((a, b) => a.top - b.top);
}

/** The text that height `y` in the window is in, or nearest to. The open one, when two are as near.
 * @param {Part[]} parts @param {number} y */
export function nearest(parts, y) {
  const far = ({ host }) => {
    const { top, bottom } = host.getBoundingClientRect();
    return Math.max(top - y, y - bottom, 0);
  };
  const own = /** @type {Part} */ (parts.find((part) => part.own));
  return parts.reduce((best, part) => far(part) < far(best) ? part : best, own);
}

/** What is marked from `one` to `other`, whichever stands first: a range in each text.
 * @param {Part[]} parts @param {End} one @param {End} other @returns {Range[]} */
export function rangesOver(parts, one, other) {
  const [a, b] = [one, other].map(({ part }) => parts.indexOf(part));
  const turned = b < a || (a === b && (other.at ?? 0) < (one.at ?? 0));
  const [first, last] = turned ? [other, one] : [one, other];
  return parts.slice(Math.min(a, b), Math.max(a, b) + 1).map((part) => {
    const { host } = part, range = host.ownerDocument.createRange(), words = host.firstChild;
    range.selectNodeContents(host);
    if (words?.nodeType !== 3) return range;
    const { length } = /** @type {Text} */ (words);
    if (part === first.part && first.at !== undefined) range.setStart(words, Math.min(first.at, length));
    if (part === last.part && last.at !== undefined) range.setEnd(words, Math.min(last.at, length));
    return range;
  });
}

/** Where the letter that was at `at` in `was` is in `now`, when somebody else has changed the words.
 * @param {string} was @param {string} now @param {number} at */
export function moved(was, now, at) {
  const { head, tail } = alike(was, now);
  return at <= head ? at : at >= was.length - tail ? at + now.length - was.length : now.length - tail;
}

const INLINE = /^(a|b|code|em|i|mark|s|small|span|strong|sub|sup|u)$/;
/** In a tab or a box that is closed: nobody sees those words. */
const CLOSED = 'details:not([open]) > :not(summary)';
/** The words in `range`. What stands on a line of its own, as an item of a list, gets one. @param {Range} range */
function wordsIn(range) {
  const { startContainer: from, endContainer: to, startOffset, endOffset } = range;
  const host = from.nodeType === 3 ? /** @type {HTMLElement} */ (from.parentElement) : from;
  const texts = host.ownerDocument.createTreeWalker(host, 4);
  /** @type {Element | null} */ let line = null;
  let words = '';
  for (let text = /** @type {Text | null} */ (texts.nextNode()); text; text = /** @type {any} */ (texts.nextNode())) {
    const part = text.data.slice(text === from ? startOffset : 0, text === to ? endOffset : undefined);
    if (!part || text.parentElement?.closest(CLOSED)) continue;
    let on = text.parentElement;
    while (on && on !== host && INLINE.test(on.localName)) on = on.parentElement;
    words += line && on !== line ? `\n${part}` : part;
    line = on;
  }
  return words;
}

/** The words that are marked, as plain text: that is what a browser copies out of a text box too. A line break between
 * two texts makes a paragraph of each when they are pasted here (../element/paste-words.js). @param {Range[]} ranges */
export const wordsOver = (ranges) => ranges.map(wordsIn).filter((words) => words.trim()).join('\n');

/** @param {ClipboardEvent} ev @param {Range[]} ranges @returns {boolean} whether the clipboard has those words now */
export function putWords({ clipboardData: data }, ranges) {
  const words = wordsOver(ranges);
  try {
    data?.setData('text/plain', words);
    return data?.getData('text/plain') === words;
  } catch { return false; }
}

/** What stands among the texts that are marked, and isn't copied with them.
 * @param {HTMLElement} canvas @param {Range[]} ranges @param {HTMLTextAreaElement} box
 * @returns {'text' | 'picture' | ''} `text`: another that is open */
export function leftOut(canvas, ranges, box) {
  const nodes = canvasBlocks(canvas), on = ranges.map(({ startContainer }) =>
    nodes.findIndex((node) => node.contains(startContainer)));
  const among = nodes.slice(Math.min(...on), Math.max(...on) + 1);
  if (among.some((node) => [...node.querySelectorAll(TEXT)].some((each) => each !== box))) return 'text';
  return among.some((node) => node.querySelector('figure, img, [role=img]')) ? 'picture' : '';
}
