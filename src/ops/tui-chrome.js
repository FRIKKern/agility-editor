import { isDataRecord } from '../model/intent.js';

/** @typedef {{ unicode?: boolean, focused?: boolean }} BorderOptions */
/** @typedef {BorderOptions & { cols?: number, status?: string }} FrameOptions */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const EMOJI = /^(?:\p{Emoji_Presentation}(?!\ufe0e)|\p{Emoji}\ufe0f|[0-9#*]\u20e3)/u;
const ZERO_WIDTH = /[\p{Cc}\p{Cf}\p{Mark}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u1160-\u11ff\ud7b0-\ud7ff]/u;
const ROW_CONTROLS = /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]+/gu;
// Unicode 17 wide and fullwidth ranges with emoji measured separately. Ambiguous glyphs use one cell.
const WIDE = new RegExp([
  String.raw`[\u1100-\u115f\u2329\u232a\u2630-\u2637\u268a-\u268f\u2e80-\u2e99\u2e9b-\u2ef3\u2f00-\u2fd5`,
  String.raw`\u2ff0-\u303e\u3041-\u3096\u3099-\u30ff\u3105-\u312f\u3131-\u318e\u3190-\u31e5`,
  String.raw`\u31ef-\u321e\u3220-\u3247\u3250-\ua48c\ua490-\ua4c6\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff`,
  String.raw`\ufe10-\ufe19\ufe30-\ufe52\ufe54-\ufe66\ufe68-\ufe6b\uff01-\uff60\uffe0-\uffe6`,
  String.raw`\u{16fe0}-\u{16fe4}\u{16ff0}-\u{16ff6}\u{17000}-\u{18cd5}\u{18cff}-\u{18d1e}\u{18d80}-\u{18df2}`,
  String.raw`\u{1aff0}-\u{1aff3}\u{1aff5}-\u{1affb}\u{1affd}-\u{1affe}\u{1b000}-\u{1b122}\u{1b132}`,
  String.raw`\u{1b150}-\u{1b152}\u{1b155}\u{1b164}-\u{1b167}\u{1b170}-\u{1b2fb}\u{1d300}-\u{1d356}`,
  String.raw`\u{1d360}-\u{1d376}\u{1f200}\u{1f202}\u{1f210}-\u{1f219}\u{1f21b}-\u{1f22e}\u{1f230}\u{1f231}`,
  String.raw`\u{1f237}\u{1f23b}\u{1f240}-\u{1f248}\u{1f260}-\u{1f265}\u{20000}-\u{2fffd}\u{30000}-\u{3fffd}]`,
].join(''), 'u');

const UNICODE = Object.freeze({
  topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘', horizontal: '─', vertical: '│',
  leftTee: '├', rightTee: '┤',
});
const UNICODE_FOCUS = Object.freeze({
  topLeft: '┏', topRight: '┓', bottomLeft: '┗', bottomRight: '┛', horizontal: '━', vertical: '┃',
  leftTee: '┣', rightTee: '┫',
});
const ASCII = Object.freeze({
  topLeft: '+', topRight: '+', bottomLeft: '+', bottomRight: '+', horizontal: '-', vertical: '|',
  leftTee: '+', rightTee: '+',
});
const ASCII_FOCUS = Object.freeze({ ...ASCII, horizontal: '=', vertical: '!' });

/** @param {object} record @param {string | number} key */
function ownValue(record, key) {
  const slot = Object.getOwnPropertyDescriptor(record, key);
  if (slot && !Object.hasOwn(slot, 'value')) throw new TypeError(`${key} must be a data property`);
  return slot?.value;
}

/** Select immutable border glyphs from explicit terminal capability and focus options. @param {BorderOptions} [opts] */
export function selectBorderCharset(opts = {}) {
  if (!isDataRecord(opts)) throw new TypeError('border options must be a data record');
  const unicode = ownValue(opts, 'unicode');
  const focused = ownValue(opts, 'focused');
  if (unicode !== undefined && typeof unicode !== 'boolean') throw new TypeError('unicode must be a boolean');
  if (focused !== undefined && typeof focused !== 'boolean') throw new TypeError('focused must be a boolean');
  if (unicode === false) return focused ? ASCII_FOCUS : ASCII;
  return focused ? UNICODE_FOCUS : UNICODE;
}

/** @param {string} glyph */
function glyphWidth(glyph) {
  if (EMOJI.test(glyph)) return 2;
  let cells = 0;
  for (const point of glyph) {
    if (ZERO_WIDTH.test(point)) continue;
    cells += WIDE.test(point) ? 2 : 1;
  }
  return cells;
}

/** Count display cells using fixed widths for printable graphemes and zero width for controls. @param {string} text */
export function measureCellWidth(text) {
  if (typeof text !== 'string') throw new TypeError('cell text must be a string');
  let cells = 0;
  for (const { segment } of GRAPHEMES.segment(text)) cells += glyphWidth(segment);
  return cells;
}

/** @param {string} text */
const cleanRow = (text) => text.replace(/\p{Cs}/gu, '�').replace(ROW_CONTROLS, ' ');

/** Take the longest whole-grapheme prefix that fits, then pad to the requested cell width.
 * @param {string} text @param {number} cols
 */
function fitRow(text, cols) {
  let end = 0, remaining = cols;
  for (const { segment, index } of GRAPHEMES.segment(text)) {
    const cells = glyphWidth(segment);
    if (cells > remaining) break;
    remaining -= cells;
    end = index + segment.length;
  }
  return text.slice(0, end) + ' '.repeat(remaining);
}

/**
 * Draw one bordered row per input line. The width includes borders and one-cell gutters.
 * An optional status has its own row at the bottom, divided from any content rows.
 * ASCII mode changes the border glyphs. Text retains its Unicode and is clipped in whole graphemes.
 * @param {readonly string[]} lines @param {FrameOptions} [opts] @returns {string}
 */
export function renderTuiFrameChrome(lines, opts = {}) {
  const border = selectBorderCharset(opts);
  const width = ownValue(opts, 'cols');
  const cols = width === undefined ? 80 : width;
  const status = ownValue(opts, 'status');
  if (!Number.isSafeInteger(cols) || cols < 4) throw new RangeError('terminal cols must be an integer >= 4');
  if (status !== undefined && typeof status !== 'string') throw new TypeError('status must be a string');
  if (!Array.isArray(lines)) throw new TypeError('frame lines must be an array');
  const length = ownValue(lines, 'length');
  if (!Number.isSafeInteger(length) || length < 0 || length > 0xffffffff) {
    throw new TypeError('frame lines must have a valid array length');
  }

  const { topLeft, topRight, bottomLeft, bottomRight, horizontal, vertical, leftTee, rightTee } = border;
  const rule = horizontal.repeat(cols - 2);
  const frame = [topLeft + rule + topRight];
  const row = (/** @type {string} */ text) => `${vertical} ${fitRow(text, cols - 4)} ${vertical}`;
  for (let index = 0; index < length; index++) {
    const line = ownValue(lines, index);
    if (typeof line !== 'string') throw new TypeError(`frame line ${index} must be a string`);
    frame.push(row(cleanRow(line)));
  }
  if (status !== undefined) {
    if (length > 0) frame.push(leftTee + rule + rightTee);
    frame.push(row(cleanRow(status).trim()));
  }
  frame.push(bottomLeft + rule + bottomRight);
  return frame.join('\n');
}
