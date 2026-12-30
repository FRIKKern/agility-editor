// The letter a press landed on, by where the letters are drawn. The browser isn't asked for the caret at a point: words
// on the canvas can't be marked, and then Safari may not tell. Measured alike in every browser: first the line, then
// the nearest edge of a letter in it. A character of several code units (an emoji, a letter with its accent) is whole.
import { cleanText } from './text-edit.js';

/** @typedef {{ left: number, right: number, top: number, bottom: number }} Box */
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LEFT_TO_RIGHT = /[\p{L}\p{N}]/u;
const middle = (/** @type {Box} */ { top, bottom }) => (top + bottom) / 2;
/** How far `at` is outside `from` to `to`. */
const outside = (/** @type {number} */ at, /** @type {number} */ from, /** @type {number} */ to) =>
  Math.max(from - at, at - to, 0);

/** @param {string} words @returns {{ index: number, segment: string }[]} */
function characters(words) {
  if (Intl.Segmenter) return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(words)];
  let index = 0;
  return [...words].map((segment) => ({ segment, index: (index += segment.length) - segment.length }));
}

/** The boxes `text` is drawn in from letter `from` to `to`: one for each line, or for each turn in its direction.
 * @param {Text} text @param {number} from @param {number} to @returns {Box[]} */
function boxes(text, from, to) {
  const range = text.ownerDocument.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  return [...range.getClientRects?.() ?? []];
}

/** The lines the first words in `node` are drawn in, or none: no words, or a page that isn't drawn.
 * @param {Element} node @returns {Box[]} */
export function wordLines(node) {
  const texts = node.ownerDocument.createTreeWalker?.(node, 4);
  for (let text = texts?.nextNode(); text; text = texts?.nextNode()) {
    const { data } = /** @type {Text} */ (text);
    if (data.trim()) return boxes(/** @type {Text} */ (text), 0, data.length);
  }
  return [];
}

/** Direction of the one box the press chose. Soft wraps don't break the search for neighbours, but a
 * paragraph break does. Trailing blanks on a drawn line take its base direction (Unicode L1).
 * @param {string} data @param {number} from @param {number} to @param {number} end @param {boolean} base */
function readsLeft(data, from, to, end, base) {
  const segment = data.slice(from, to);
  if (RIGHT_TO_LEFT.test(segment)) return true;
  if (LEFT_TO_RIGHT.test(segment)) return false;
  if (!/\S/.test(data.slice(from, end))) return base;

  // Common separators and signs that travel with ASCII digits (W4, W5).
  const atLeft = /\d/.test(data[from - 1]), atRight = /\d/.test(data[to]);
  if (atLeft && atRight && /^[.,:+/-]$/.test(segment)) return false;
  if ((atLeft || atRight) && /^[#%‰‱\p{Sc}]$/u.test(segment)) return false;

  // For the neighbouring signs, ASCII digits count like the preceding strong letter (W7, N1),
  // Arabic-Indic digits like a right-to-left letter. Don't look back for a sign at the end.
  const after = data.slice(to).match(/^[^\p{L}\p{N}\r\n]*([\p{L}\p{N}])/u)?.[1];
  if (!after) return base;
  const before = data.slice(0, from).match(/([\p{L}\u0660-\u0669])[^\p{L}\u0660-\u0669\r\n]*$/u)?.[1];
  if (!before) return base;
  // Like neighbours give their direction to the signs between them (N1), unlike ones leave the base (N2).
  const rtl = RIGHT_TO_LEFT.test(before);
  return /\d/.test(after) || RIGHT_TO_LEFT.test(after) === rtl ? rtl : base;
}

/** Which letter of the plain words in `host` the caret goes before, for a press at `x`, `y` in the window. Beside the
 * words it is the nearest end of the line. Undefined where that can't be told: no words, or not one plain text.
 * @param {HTMLElement} host @param {number} x @param {number} y @returns {number | undefined} */
export function letterAt(host, x, y) {
  const text = /** @type {Text | null} */ (host.firstChild);
  if (text?.nodeType !== 3 || host.childNodes.length > 1) return undefined;
  const { data } = text, lines = boxes(text, 0, data.length);
  if (!lines.length) return undefined;
  const line = lines.reduce((best, box) =>
    outside(y, box.top, box.bottom) < outside(y, best.top, best.bottom) ? box : best);
  const half = (line.bottom - line.top) / 2, high = middle(line);
  /** Letters follow each other down the page, so the first one below a height is found by halves.
   * @param {number} height */
  const firstBelow = (height) => {
    let low = 0, end = data.length;
    while (low < end) {
      const at = (low + end) >> 1;
      // A space where a line breaks may have no box. The next letter that has one tells.
      let next = at, box = boxes(text, at, at + 1)[0];
      while (!box && ++next < end) box = boxes(text, next, next + 1)[0];
      if (box && middle(box) <= height) low = next + 1; else end = at;
    }
    return low;
  };
  const start = firstBelow(high - half), end = firstBelow(high + half);
  const base = host.ownerDocument.defaultView?.getComputedStyle(host).direction === 'rtl';
  let from = start, to = start, rightHalf = false, near = Infinity;
  for (const { segment, index } of characters(data.slice(start, end))) {
    const at = start + index, next = at + segment.length;
    for (const { left, right } of boxes(text, at, next)) {
      const far = outside(x, left, right);
      if (far >= near) continue;
      near = far;
      from = at;
      to = next;
      rightHalf = x > (left + right) / 2;
    }
  }
  let place = rightHalf === readsLeft(data, from, to, end, base) ? from : to;
  // After the space a line breaks at, or after its line break, the caret would stand at the start of the next line.
  if (place === end && end < data.length) while (place > start && /\s/.test(data[place - 1])) place--;
  return place;
}

/** The same in an open text, for a press beside it. A browser tells nothing of the letters in one, so its words are set
 * once more in its place, and taken away before anything is drawn.
 * @param {HTMLTextAreaElement} box @param {number} x @param {number} y @returns {number | undefined} */
export function letterInBox(box, x, y) {
  if (!box.value) return 0;
  const copy = box.ownerDocument.createElement('span');
  copy.dir = box.dir;
  copy.textContent = box.value;
  copy.style.cssText = `${box.style.cssText};position:absolute;visibility:hidden;white-space:pre-wrap;`
    + `overflow-wrap:break-word;width:${box.offsetWidth}px`;
  box.before(copy);
  const from = box.getBoundingClientRect(), to = copy.getBoundingClientRect();
  const at = letterAt(copy, x - from.left + to.left, y - from.top + to.top);
  copy.remove();
  return at;
}

/** Where place `at` in the words as they were drawn is in the same words as they are stored: blanks at the ends have
 * gone, and in one line several are one. Undefined when they are other words.
 * @param {string | undefined} drawn @param {number | undefined} at @param {string} stored @param {boolean} multiline */
export function placeKept(drawn = '', at, stored, multiline) {
  if (at === undefined || drawn === stored) return at;
  if (cleanText(drawn, multiline) !== stored) return undefined;
  return Math.min(cleanText(`${drawn.slice(0, at)}|`, multiline).length - 1, stored.length);
}
