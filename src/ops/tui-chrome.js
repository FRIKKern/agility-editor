// Terminal frame chrome: border glyphs, display cells and bordered rows. Options and lines are read as own data,
// each (object, key) at most once per call within a read budget: no getter, setter or prototype supplies a value, and a
// proxy trap that throws is refused as data with a fresh error. Built-ins are taken at load, so a page that replaces
// them later changes no glyph, width or row.
const apply = Reflect.apply, { getOwnPropertyDescriptor: describe, getPrototypeOf: protoOf, hasOwn } = Object;
const OBJECT_PROTO = Object.prototype, isArray = Array.isArray, { isSafeInteger } = Number;
const SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const SavedTypeError = TypeError, SavedRangeError = RangeError, exec = RegExp.prototype.exec;
const { codePointAt, slice, repeat, trim } = String.prototype;
/** A fresh error from the constructors taken at load, called through apply. @param {string} message @returns {Error} */
const typeError = (message) => apply(SavedTypeError, undefined, [message]);
/** @param {string} message @returns {Error} */
const rangeError = (message) => apply(SavedRangeError, undefined, [message]);
// The most lines a frame draws, and the reads one call may make: its four options, the lines' length and each line.
const MAX_LINES = 65535, READ_BUDGET = MAX_LINES + 5;

/** @typedef {{ unicode?: boolean, focused?: boolean }} BorderOptions */
/** @typedef {BorderOptions & { cols?: number, status?: string }} FrameOptions */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const segment = Intl.Segmenter.prototype.segment, PROBE = apply(segment, GRAPHEMES, ['']);
const segmentsIterator = apply(protoOf, undefined, [PROBE])[Symbol.iterator];
const nextSegment = apply(protoOf, undefined, [apply(segmentsIterator, PROBE, [])]).next;
const EMOJI = /^(?:\p{Emoji_Presentation}(?!\ufe0e)|\p{Emoji}\ufe0f|[0-9#*]\u20e3)/u;
const ZERO_WIDTH = /[\p{Cc}\p{Cf}\p{Mark}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u1160-\u11ff\ud7b0-\ud7ff]/u;
// One code point that a row turns into a space; a run of them is one space.
const ROW_CONTROL = /^[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]$/u;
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

/** A record's own data at `key`, else undefined; an accessor, or a trap that throws, is refused.
 * @param {object} record @param {string | number} key */
function ownValue(record, key) {
  let slot;
  try {
    slot = apply(describe, undefined, [record, key]);
  } catch {
    throw typeError(`${key} must be a data property`);
  }
  if (slot === undefined) return undefined;
  if (!apply(hasOwn, undefined, [slot, 'value'])) throw typeError(`${key} must be a data property`);
  return slot.value;
}

/** A reader for one call: each (object, key) is described at most once, and no read runs past READ_BUDGET.
 * @returns {(record: object, key: string | number) => unknown} */
function reader() {
  const seen = new SavedMap();
  let budget = READ_BUDGET;
  return (record, key) => {
    if (budget-- <= 0) throw rangeError('frame options and lines are read past their budget');
    let keys = apply(mapGet, seen, [record]);
    if (keys === undefined) apply(mapSet, seen, [record, (keys = new SavedMap())]);
    if (!apply(mapHas, keys, [key])) apply(mapSet, keys, [key, ownValue(record, key)]);
    return apply(mapGet, keys, [key]);
  };
}

/** A plain object or one with no prototype; a proxy whose trap throws is none. @param {unknown} value */
function isDataRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    const proto = apply(protoOf, undefined, [value]);
    return proto === OBJECT_PROTO || proto === null;
  } catch {
    return false;
  }
}

/** @param {unknown} opts @param {ReturnType<typeof reader>} read */
function borderOf(opts, read) {
  if (!isDataRecord(opts)) throw typeError('border options must be a data record');
  const record = /** @type {object} */ (opts);
  const unicode = read(record, 'unicode');
  const focused = read(record, 'focused');
  if (unicode !== undefined && typeof unicode !== 'boolean') throw typeError('unicode must be a boolean');
  if (focused !== undefined && typeof focused !== 'boolean') throw typeError('focused must be a boolean');
  if (unicode === false) return focused ? ASCII_FOCUS : ASCII;
  return focused ? UNICODE_FOCUS : UNICODE;
}

/** Select immutable border glyphs from explicit terminal capability and focus options. @param {BorderOptions} [opts] */
export function selectBorderCharset(opts = {}) {
  return borderOf(opts, reader());
}

/** Whether `pattern` matches `text`, through exec as it was at load. @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** The code point at `at`, or the lone surrogate there, as the string iterator yields it.
 * @param {string} text @param {number} at */
const pointAt = (text, at) => apply(slice, text, [at, at + (apply(codePointAt, text, [at]) > 0xffff ? 2 : 1)]);

/** Calls `visit` with each grapheme of `text` and where it starts, until it returns false.
 * @param {string} text @param {(glyph: string, index: number) => boolean} visit */
function eachGrapheme(text, visit) {
  const iterator = apply(segmentsIterator, apply(segment, GRAPHEMES, [text]), []);
  for (let step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    if (!visit(step.value.segment, step.value.index)) return;
  }
}

/** @param {string} glyph */
function glyphWidth(glyph) {
  if (matches(EMOJI, glyph)) return 2;
  let cells = 0;
  for (let at = 0; at < glyph.length;) {
    const point = pointAt(glyph, at);
    at += point.length;
    if (matches(ZERO_WIDTH, point)) continue;
    cells += matches(WIDE, point) ? 2 : 1;
  }
  return cells;
}

/** Count display cells using fixed widths for printable graphemes and zero width for controls. @param {string} text */
export function measureCellWidth(text) {
  if (typeof text !== 'string') throw typeError('cell text must be a string');
  let cells = 0;
  eachGrapheme(text, (glyph) => { cells += glyphWidth(glyph); return true; });
  return cells;
}

/** A lone surrogate becomes U+FFFD, and each run of controls, bidi controls and line breaks one space.
 * @param {string} text */
function cleanRow(text) {
  let row = '', run = false;
  for (let at = 0; at < text.length;) {
    const point = pointAt(text, at), unit = apply(codePointAt, point, [0]);
    at += point.length;
    const lone = point.length === 1 && unit >= 0xd800 && unit <= 0xdfff, control = !lone && matches(ROW_CONTROL, point);
    if (!control) row += lone ? '�' : point;
    else if (!run) row += ' ';
    run = control;
  }
  return row;
}

/** Take the longest whole-grapheme prefix that fits, then pad to the requested cell width.
 * @param {string} text @param {number} cols
 */
function fitRow(text, cols) {
  let end = 0, remaining = cols;
  eachGrapheme(text, (glyph, index) => {
    const cells = glyphWidth(glyph);
    if (cells > remaining) return false;
    remaining -= cells;
    end = index + glyph.length;
    return true;
  });
  return apply(slice, text, [0, end]) + apply(repeat, ' ', [remaining]);
}

/**
 * Draw one bordered row per input line. The width includes borders and one-cell gutters.
 * An optional status has its own row at the bottom, divided from any content rows.
 * ASCII mode changes the border glyphs. Text retains its Unicode and is clipped in whole graphemes.
 * At most MAX_LINES lines are drawn; a longer list is refused before any line is read.
 * @param {readonly string[]} lines @param {FrameOptions} [opts] @returns {string}
 */
export function renderTuiFrameChrome(lines, opts = {}) {
  const read = reader();
  const border = borderOf(opts, read);
  const width = read(opts, 'cols');
  const cols = width === undefined ? 80 : width;
  const status = read(opts, 'status');
  if (!apply(isSafeInteger, undefined, [cols]) || /** @type {number} */ (cols) < 4) {
    throw rangeError('terminal cols must be an integer >= 4');
  }
  if (status !== undefined && typeof status !== 'string') throw typeError('status must be a string');
  let list = false;
  try {
    list = apply(isArray, undefined, [lines]);
  } catch {}
  if (!list) throw typeError('frame lines must be an array');
  const length = read(lines, 'length');
  if (!apply(isSafeInteger, undefined, [length]) || /** @type {number} */ (length) < 0
    || /** @type {number} */ (length) > MAX_LINES) {
    throw typeError('frame lines must have a valid array length');
  }

  const { topLeft, topRight, bottomLeft, bottomRight, horizontal, vertical, leftTee, rightTee } = border;
  const inner = /** @type {number} */ (cols), rule = apply(repeat, horizontal, [inner - 2]);
  const row = (/** @type {string} */ text) => `\n${vertical} ${fitRow(text, inner - 4)} ${vertical}`;
  let frame = topLeft + rule + topRight;
  for (let index = 0; index < /** @type {number} */ (length); index++) {
    const line = read(lines, index);
    if (typeof line !== 'string') throw typeError(`frame line ${index} must be a string`);
    frame += row(cleanRow(line));
  }
  if (status !== undefined) {
    if (/** @type {number} */ (length) > 0) frame += `\n${leftTee}${rule}${rightTee}`;
    frame += row(apply(trim, cleanRow(/** @type {string} */ (status)), []));
  }
  return `${frame}\n${bottomLeft}${rule}${bottomRight}`;
}
