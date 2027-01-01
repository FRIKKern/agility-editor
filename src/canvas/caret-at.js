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

/** The words in `host`, which stand in several texts when some of them have marks, and the boxes of letters in all of
 * them together. @param {HTMLElement} host */
function wordsIn(host) {
  const walk = host.ownerDocument.createTreeWalker(host, 4);
  /** @type {{ text: Text, start: number }[]} */ const all = [];
  let data = '';
  for (let text = walk.nextNode(); text; text = walk.nextNode()) {
    all.push({ text: /** @type {Text} */ (text), start: data.length });
    data += /** @type {Text} */ (text).data;
  }
  return { data, boxes: (/** @type {number} */ from, /** @type {number} */ to) => all.flatMap(({ text, start }) => {
    const a = Math.max(from - start, 0), b = Math.min(to - start, text.data.length);
    return a < b ? boxes(text, a, b) : [];
  }) };
}
const MARKS = /^(a|em|strong|br)$/;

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

/** Which letter of the words in `host` the caret goes before, for a press at `x`, `y` in the window. Beside the
 * words it is the nearest end of the line. Undefined where that can't be told: no words, or others than a text has.
 * @param {HTMLElement} host @param {number} x @param {number} y @returns {number | undefined} */
export function letterAt(host, x, y) {
  if ([...host.querySelectorAll('*')].some(({ localName }) => !MARKS.test(localName))) return undefined;
  const { data, boxes } = wordsIn(host), lines = boxes(0, data.length);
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
      let next = at, box = boxes(at, at + 1)[0];
      while (!box && ++next < end) box = boxes(next, next + 1)[0];
      if (box && middle(box) <= height) low = next + 1; else end = at;
    }
    return low;
  };
  const start = firstBelow(high - half), end = firstBelow(high + half);
  let rtl = host.ownerDocument.defaultView?.getComputedStyle(host).direction === 'rtl';
  let place = start, near = Infinity;
  for (const { segment, index } of characters(data.slice(start, end))) {
    if (RIGHT_TO_LEFT.test(segment)) rtl = true; else if (LEFT_TO_RIGHT.test(segment)) rtl = false;
    const from = start + index, to = from + segment.length;
    for (const { left, right } of boxes(from, to)) {
      const far = outside(x, left, right);
      if (far >= near) continue;
      near = far;
      place = (x > (left + right) / 2) === rtl ? from : to;
    }
  }
  // After the space a line breaks at, or after its line break, the caret would stand at the start of the next line.
  if (place === end && end < data.length) while (place > start && /\s/.test(data[place - 1])) place--;
  return place;
}

/** The same in an open text, for a press beside it. A browser tells nothing of the letters in a textarea, so its words
 * are set once more in its place, and taken away before anything is drawn.
 * @param {HTMLTextAreaElement} box @param {number} x @param {number} y @returns {number | undefined} */
export function letterInBox(box, x, y) {
  if (!box.value) return 0;
  if (box.localName !== 'textarea') return letterAt(box, x, y);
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

/** Where place `at` in the words as they were drawn is in the same words as they are stored after cleaning.
 * Undefined when they are other words.
 * @param {string | undefined} drawn @param {number | undefined} at @param {string} stored @param {boolean} multiline */
export function placeKept(drawn = '', at, stored, multiline) {
  if (at === undefined || drawn === stored) return at;
  if (cleanText(drawn, multiline) !== stored) return undefined;
  return cleanText(drawn, multiline, at).length;
}
