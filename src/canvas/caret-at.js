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

/** Correct the line's running direction only for signs whose context we can resolve.
 * @param {string} data @param {number} from @param {number} to @param {number} end
 * @param {boolean} base @param {boolean} running */
function readsLeft(data, from, to, end, base, running) {
  if (to !== from + 1 || /[\u202a-\u202e\u2066-\u2069]/.test(data)) return running;
  const sign = data[from];
  if (RIGHT_TO_LEFT.test(sign) || LEFT_TO_RIGHT.test(sign)) return running;
  // A mark without a box can look like a wrap and cause the trailing blanks to be clamped.
  if (/\s/.test(sign) && end < data.length && (sign !== ' ' || /\p{Cf}/u.test(data[end]))) return running;
  // One token per UTF-16 unit. W2 precedes W5: EN after AL becomes AN. Keep EN as e or E according to
  // its eventual neighbour direction (L or R, W7). Brackets need N0, so don't infer across them.
  const edge = base ? 'R' : 'L', unpaired = !/[([{]/.test(data) || !/[)\]}]/.test(data);
  let strong = edge;
  const types = data.replace(/[\s\S]/g, c => {
    if (/[\r\n]/.test(c)) return strong = edge;
    const letter = /\p{L}/u.test(c);
    if (c === '\u200e' || (letter && /[\p{sc=Latin}\p{sc=Greek}\p{sc=Han}\u0400-\u052f\u0900-\u097f]/u.test(c)))
      return strong = 'L';
    if (/[\u200f\u07c0-\u07c9]/.test(c) || (letter && /\p{sc=Nko}/u.test(c))
      || (/\p{sc=Hebrew}/u.test(c) && (letter || /\p{P}/u.test(c)))) return strong = 'R';
    if (/[\u060b\u061b-\u061f\u0700-\u070d]/.test(c) || (letter && RIGHT_TO_LEFT.test(c))) return strong = 'A';
    if (/[٠-٩]/.test(c)) return 'a';
    if (/[0-9۰-۹]/.test(c)) return strong === 'A' ? 'a' : strong === 'L' ? 'e' : strong === 'R' ? 'E' : '?';
    if (/[#%°‰‱$€£¥]/.test(c)) return 't';
    if (/[.,:/，：\u00a0\u060c+-]/.test(c)) return /[+-]/.test(c) ? 's' : 'c';
    if (/[ !?;…'"&*@_‐-―‘’“”«»。、！？；·]/.test(c)) return '-';
    if (/[()[\]{}]/.test(c)) return unpaired ? '-' : '?';
    return strong = '?';
  });
  const kind = types[from], left = types.slice(0, from), right = types.slice(to);
  // To reverse the running direction we need evidence of both directions. An outer neutral takes the base.
  const witness = (running ? /[RA]/ : /[LeEa]/).test(types) || (running === base && /^[-cs]|[-cs]$/.test(types));
  if (kind === '?' || !witness) return running;
  if (/[LRA]/.test(kind)) return kind !== 'L';
  if (/^ +$/.test(data.slice(from, end))) return base; // L1 at a soft wrap.
  // W4, W5. A separator or terminator joined to digits reads left to right like the digits themselves.
  if ((kind === 'c' || kind === 's') && left.at(-1) === right[0] && /[eE]$/.test(left)) return false;
  if (kind === 'c' && left.endsWith('a') && right.startsWith('a')) return false;
  if (kind === 't' && (/[eE]t*$/.test(left) || /^t*[eE]/.test(right))) return false;
  // The rest are neutral (W6). Joined signs have the neighbour direction of the digits beside them.
  const before = left.match(/[^-tcs](?=[-tcs]*$)/)?.[0] ?? edge;
  const after = right.match(/[^-tcs]/)?.[0] ?? edge;
  if ((kind === '-' || (/[cs]/.test(kind) && (!left || !right))) && (before === edge || after === edge)) return base;
  if (before === '?' || after === '?') return running;
  const rtl = /[RAaE]/.test(before);
  return rtl === /[RAaE]/.test(after) ? rtl : base;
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
  let rtl = base, running = base, from = start, to = start, rightHalf = false, near = Infinity;
  for (const { segment, index } of characters(data.slice(start, end))) {
    if (RIGHT_TO_LEFT.test(segment)) rtl = true; else if (LEFT_TO_RIGHT.test(segment)) rtl = false;
    const at = start + index, next = at + segment.length;
    for (const { left, right } of boxes(text, at, next)) {
      const far = outside(x, left, right);
      if (far >= near) continue;
      near = far;
      running = rtl;
      from = at;
      to = next;
      rightHalf = x > (left + right) / 2;
    }
  }
  let place = rightHalf === readsLeft(data, from, to, end, base, running) ? from : to;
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
