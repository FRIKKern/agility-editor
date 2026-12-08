import { isDataRecord } from '../model/intent.js';

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const ESCAPES = new RegExp([
  String.raw`(?:\x1b\]|\x9d)[^\x07\x18\x1a\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?`,
  String.raw`(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[^\x18\x1a\x1b\x9c]*(?:\x1b\\|\x9c)?`,
  String.raw`(?:\x1b\[|\x9b)[\x00-\x17\x19\x1c-\x3f]*[\x40-\x7e]?`,
  String.raw`\x1b[\x20-\x2f]*[\x30-\x7e]?`,
].join('|'), 'gu');
const BREAK = /\r\n|[\r\n\u2028\u2029]/u;
const GAP = /^[ \u1680\u2000-\u2006\u2008-\u200a\u205f\u3000]$/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Mark}\u1160-\u11ff\ud7b0-\ud7ff]/u;
const WIDE = /[\u1100-\u115f\u2329\u232a\u2630-\u2637\u268a-\u268f\u2e80-\u303e\u3040-\u3247\u3250-\ua4c6]/u;
const WIDE_FORMS = /[\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6b\uff01-\uff60\uffe0-\uffe6]/u;
const WIDE_SCRIPT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1d300}-\u{1d376}\u{1f200}-\u{1f265}]/u;
const WIDE_IDEOGRAPH = /[\u{20000}-\u{3fffd}]/u;
const EMOJI = /\p{Emoji_Presentation}(?!\ufe0e)|\p{Emoji}\ufe0f|[#*0-9]\ufe0f?\u20e3/u;
const EMOJI_JOIN = /\p{Extended_Pictographic}[^\u200d]*\u200d\p{Extended_Pictographic}/u;
const ELLIPSIS = '…';
const MAX_COLUMNS = 65535;

/** @param {string} text */
function sanitize(text) {
  const printable = text.replace(ESCAPES, '').replace(/\p{Surrogate}/gu, '\ufffd');
  return printable.replace(/[\p{Cc}\p{Bidi_Control}]/gu, (char) => {
    if (char === '\t') return ' ';
    return char === '\r' || char === '\n' ? char : '';
  });
}

/** @param {string} glyph */
function cellsOf(glyph) {
  if (EMOJI.test(glyph) || EMOJI_JOIN.test(glyph)) return 2;
  let cells = 0;
  for (const char of glyph) {
    if (INVISIBLE.test(char)) continue;
    cells += WIDE.test(char) || WIDE_FORMS.test(char) || WIDE_SCRIPT.test(char) || WIDE_IDEOGRAPH.test(char) ? 2 : 1;
  }
  return cells;
}

/** @param {string} text @param {number} [limit] @param {boolean} [trimGap] */
function takeCells(text, limit = Infinity, trimGap = false) {
  let end = 0, cells = 0, kept = 0;
  for (const { segment, index } of GRAPHEMES.segment(text)) {
    const width = cellsOf(segment);
    if (cells + width > limit) break;
    cells += width;
    if (!trimGap || !GAP.test(segment)) {
      end = index + segment.length;
      kept = cells;
    }
  }
  return { text: text.slice(0, end), cells: kept };
}

/** Measure the widest hard line after stripping terminal escapes. Ambiguous glyphs use one cell.
 * @param {string} text
 */
export function tuiCellWidth(text) {
  if (typeof text !== 'string') throw new TypeError('Terminal text must be a string');
  let width = 0;
  for (const line of sanitize(text).split(BREAK)) width = Math.max(width, takeCells(line).cells);
  return width;
}

/** @param {object} record @param {string | number} key @param {boolean} [required] */
function ownData(record, key, required = false) {
  const entry = Object.getOwnPropertyDescriptor(record, key);
  if (!entry && !required) return undefined;
  if (!entry || !Object.hasOwn(entry, 'value')) throw new TypeError(`Expected own data at ${key}`);
  return entry.value;
}

/** @param {unknown} input @returns {string[]} */
function sourceText(input) {
  if (typeof input === 'string') return [input];
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype)
    throw new TypeError('Terminal text must be a string or a dense list of strings');
  const length = ownData(input, 'length', true);
  if (!Number.isSafeInteger(length) || length < 0 || length > 0xffffffff)
    throw new TypeError('Invalid terminal text list length');
  const parts = [];
  for (let i = 0; i < length; i++) {
    const part = ownData(input, i, true);
    if (typeof part !== 'string') throw new TypeError('Terminal text entries must be strings');
    parts.push(part);
  }
  return parts;
}

/** @param {string} text */
function* words(text) {
  let glyphs = [], cells = 0;
  for (const { segment } of GRAPHEMES.segment(text)) {
    if (GAP.test(segment)) {
      if (glyphs.length) yield { glyphs, cells };
      glyphs = [];
      cells = 0;
    } else {
      const width = cellsOf(segment);
      glyphs.push({ segment, width });
      cells += width;
    }
  }
  if (glyphs.length) yield { glyphs, cells };
}

/** @param {string} text @param {RegExp} pattern */
function matchingPrefix(text, pattern) {
  const length = pattern.exec(text)?.[0].length ?? 0;
  return length ? text.slice(0, GRAPHEMES.segment(text).containing(length)?.index ?? text.length) : '';
}

/** @param {string} text @param {string} prefix @param {number} indent @param {number} columns */
function prefixes(text, prefix, indent, columns) {
  const source = text.slice(matchingPrefix(text, /^ +/u).length);
  const quote = matchingPrefix(source, /^(?:> *)+/u);
  const rest = source.slice(quote.length);
  const marker = matchingPrefix(rest, /^(?:[-+*•]|[0-9]+[.)])(?: +|$)/u);
  const quotePrefix = quote.replaceAll(' ', '').replaceAll('>', '> ');
  const lead = (marker ? marker.trimEnd() + ' ' : '') + prefix;
  const hanging = Math.min(columns, takeCells(lead).cells + indent);
  return { body: rest.slice(marker.length), first: quotePrefix + lead, next: quotePrefix + ' '.repeat(hanging) };
}

/** Keep a separator when squeezing a prefix so it cannot join a body grapheme.
 * @param {string} prefix @param {number} room
 */
function fitPrefix(prefix, room) {
  if (room === 0) return '';
  const fit = takeCells(prefix, room);
  if (fit.text === prefix) return fit.text;
  return takeCells(fit.text, room - 1).text + ' ';
}

/** @param {string} text @param {string} prefix @param {number} indent @param {number} columns */
function* wrapLine(text, prefix, indent, columns) {
  const { body, first, next } = prefixes(text, prefix, indent, columns);
  let decoration = first, lead = '', line = '', used = 0, loss = false;
  for (const { glyphs, cells } of words(body)) {
    if (line && used + 1 + cells > columns) {
      yield { lead, line, loss };
      decoration = next;
      line = '';
      used = 0;
      loss = false;
    }
    if (line) {
      line += ' ';
      used++;
    }
    for (const glyph of glyphs) {
      const width = glyph.width > columns ? 1 : glyph.width;
      if (line && used + width > columns) {
        yield { lead, line, loss };
        decoration = next;
        line = '';
        loss = false;
      }
      if (!line) {
        lead = fitPrefix(decoration, columns - width);
        used = takeCells(lead).cells;
      }
      line += glyph.width > columns ? ELLIPSIS : glyph.segment;
      used += width;
      loss ||= glyph.width > columns;
    }
  }
  if (!line) lead = takeCells(decoration, columns, true).text;
  yield { lead, line, loss };
}

/** @param {string} line @param {number} columns @param {'left' | 'center' | 'right'} align */
function alignLine(line, columns, align) {
  if (!line || align === 'left') return line;
  const free = columns - takeCells(line).cells;
  const padding = align === 'right' ? free : Math.floor(free / 2);
  if (!padding) return line;
  // A leading combining cluster can absorb the first padding space.
  const first = GRAPHEMES.segment(line).containing(0).segment;
  const absorbed = 1 + cellsOf(first) - takeCells(' ' + first).cells;
  return ' '.repeat(padding + absorbed) + line;
}

/** @typedef {{ maxColumns: number, align?: 'left' | 'center' | 'right',
 *   maxLines?: number, prefix?: string, hangingIndent?: number }} WrapOptions */

/**
 * Greedily wrap prose in 1–65535 terminal columns. Hard lines and list entries start fresh, and runs of
 * breakable spacing between words become one space. Quote prefixes repeat. List markers and an optional
 * literal prefix hang, with hangingIndent adding cells to continuation rows. Prefixes yield room to text
 * at narrow widths. A glyph wider than the entire row occupies one ellipsis cell.
 * Alignment adds only leading padding, with an odd spare cell on the right when centered.
 * maxLines limits the whole result. It can be zero. Omitted rows add an ellipsis to the last retained row.
 * @param {string | readonly string[]} input @param {WrapOptions} options
 * @returns {Readonly<{ lines: readonly string[], truncated: boolean }>}
 */
export function wrapTuiText(input, options) {
  if (!isDataRecord(options) || Array.isArray(options))
    throw new TypeError('Terminal wrap options must be a plain record');
  const columns = ownData(options, 'maxColumns', true);
  const linesLimit = ownData(options, 'maxLines');
  const indent = ownData(options, 'hangingIndent');
  const align = ownData(options, 'align');
  const prefix = ownData(options, 'prefix');
  if (!Number.isSafeInteger(columns) || columns < 1 || columns > MAX_COLUMNS)
    throw new RangeError('maxColumns must be an integer from 1 to 65535');
  if (linesLimit !== undefined && (!Number.isSafeInteger(linesLimit) || linesLimit < 0))
    throw new RangeError('maxLines must be a nonnegative safe integer');
  if (indent !== undefined && (!Number.isSafeInteger(indent) || indent < 0))
    throw new RangeError('hangingIndent must be a nonnegative safe integer');
  if (align !== undefined && align !== 'left' && align !== 'center' && align !== 'right')
    throw new TypeError('align must be left, center, or right');
  if (prefix !== undefined && typeof prefix !== 'string') throw new TypeError('prefix must be a string');
  const cleanPrefix = sanitize(prefix ?? '').replace(/\s+/gu, ' ').trim();
  const marker = cleanPrefix ? cleanPrefix + ' ' : '';
  const retained = [];
  let truncated = false, omitted = false;
  source: for (const part of sourceText(input)) {
    for (const hardLine of sanitize(part).split(BREAK)) {
      for (const row of wrapLine(hardLine, marker, indent ?? 0, columns)) {
        if (retained.length === linesLimit) {
          truncated = omitted = true;
          break source;
        }
        retained.push(row);
        truncated ||= row.loss;
      }
    }
  }
  const lines = retained.map(({ lead, line }, index) => {
    if (omitted && index === retained.length - 1) {
      const start = fitPrefix(lead, columns - 1);
      line = start + takeCells(line, columns - takeCells(start).cells - 1, true).text + ELLIPSIS;
    } else {
      line = lead + line;
    }
    return alignLine(line, columns, align ?? 'left');
  });
  return Object.freeze({ lines: Object.freeze(lines), truncated });
}
