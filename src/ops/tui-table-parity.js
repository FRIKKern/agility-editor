import { fieldPath } from '../model/binding.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ cols: 80 | 120, ascii: boolean }} Grid */
/** @typedef {Partial<Grid> & { doc?: object }} Options */
/** @typedef {Readonly<{ text: string, field?: string }>} Cell */
/** @typedef {Readonly<{ headers: readonly Cell[], rows: readonly (readonly Cell[])[] }>} Table */
/** @typedef {Table & Readonly<Grid & { field?: string }>} Plan */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const CONTROL = /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u;
const ESCAPE = new RegExp(CONTROL.source + '|[\\\\\\\\|│]|^ +| +$| {2,}', 'gu');
const ZERO = /[\u1160-\u11ff\ud7b0-\ud7ff\p{Mark}\p{Default_Ignorable_Code_Point}]/u;
// Unicode 16.0 wide/fullwidth ranges, excluding emoji presentation and marks.
const WIDE = new RegExp('[' + (
  '1100-115f 2329-232a 2630-2637 268a-268f 2e80-2e99 2e9b-2ef3 2f00-2fd5 2ff0-3029 3030-303e 3041-3096 ' +
  '309b-30ff 3105-312f 3131-318e 3190-31e5 31ef-321e 3220-3247 3250-a48c a490-a4c6 a960-a97c ac00-d7a3 ' +
  'f900-faff fe10-fe19 fe30-fe52 fe54-fe66 fe68-fe6b ff01-ff60 ffe0-ffe6 16fe0-16fe3 17000-187f7 18800-18cd5 ' +
  '18cff-18d08 1aff0-1aff3 1aff5-1affb 1affd-1affe 1b000-1b122 1b132 1b150-1b152 1b155 1b164-1b167 1b170-1b2fb ' +
  '1d300-1d356 1d360-1d376 1f200 1f202 1f210-1f219 1f21b-1f22e 1f230-1f231 1f237 1f23b 1f240-1f248 1f260-1f265 ' +
  '20000-2fffd 30000-3fffd'
).replace(/[a-f0-9]+/g, (hex) => '\\u{' + hex + '}').replaceAll(' ', '') + ']', 'u');

/** @param {unknown} value @param {string} path @returns {object} */
function record(value, path) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) return value;
  }
  throw new TypeError(path + ' needs a plain object');
}
/** @param {object} value @param {string | number} key @param {unknown} [fallback] @returns {unknown} */
function own(value, key, fallback) {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (slot && !Object.hasOwn(slot, 'value')) throw new TypeError(key + ' must be an own data property');
  return slot?.value === undefined ? fallback : slot.value;
}
/** @param {unknown} value @param {string} path @param {number} [size] */
function array(value, path, size) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    throw new TypeError(path + ' needs a standard array');
  const length = /** @type {number} */ (own(value, 'length'));
  if (size !== undefined && length !== size) throw new TypeError(path + ' must match headers');
  // Check keys before copying slots.
  if (length && (!Object.hasOwn(value, 0) || !Object.hasOwn(value, length - 1)
      || Object.getOwnPropertyNames(value).length <= length)) throw new TypeError(path + ' needs a dense array');
  const items = [];
  for (let i = 0; i < length; i++) {
    if (!Object.hasOwn(value, i)) throw new TypeError(path + ' needs a dense array');
    items.push(own(value, i));
  }
  return items;
}
/** @param {Options} value @param {object} [defaults] @returns {Grid & { doc: object }} */
function settings(value, defaults = {}) {
  const opts = record(value, 'options');
  const cols = own(opts, 'cols', own(defaults, 'cols', 80));
  const ascii = own(opts, 'ascii', own(defaults, 'ascii', false));
  const doc = own(opts, 'doc');
  if (cols !== 80 && cols !== 120) throw new RangeError('cols must be 80 or 120');
  if (typeof ascii !== 'boolean') throw new TypeError('ascii must be boolean');
  return { cols, ascii, doc: doc === undefined ? {} : record(doc, 'options.doc') };
}
/** @param {object} element @param {object} doc @param {string} path */
function resolve(element, doc, path) {
  const value = own(element, 'binding');
  if (value === undefined) return {};
  const binding = record(value, path + '.binding');
  const field = own(binding, 'field');
  const keys = fieldPath(field);
  if (!keys) throw new TypeError(path + ' needs a safe field path');
  const fallback = own(binding, 'fallback');
  if (fallback !== undefined && typeof fallback !== 'string') throw new TypeError(path + ' needs a text fallback');
  let live = /** @type {unknown} */ (doc);
  for (const key of keys) {
    if (live == null) break;
    live = own(record(live, path), key);
  }
  return { field: /** @type {string} */ (field), value: live ?? fallback };
}
/** @param {unknown} value @param {object} doc @param {string} path @returns {Cell} */
function cell(value, doc, path) {
  if (value !== null && typeof value === 'object') {
    const element = record(value, path);
    const { field, value: live } = resolve(element, doc, path);
    return Object.freeze({ text: scalar(live ?? own(element, 'text'), path), field });
  }
  return Object.freeze({ text: scalar(value, path) });
}
/** @param {unknown} value @param {string} path */
function scalar(value, path) {
  if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return String(value);
  throw new TypeError(path + ' needs text or a finite scalar');
}
/** @param {object} source @param {object} doc @returns {Table} */
function table(source, doc) {
  const raw = own(source, 'headers');
  const headings = raw === undefined ? array(own(source, 'columns'), 'columns')
    .map((column) => own(record(column, 'column'), 'header')) : array(raw, 'headers');
  const headers = headings.map((value, i) => cell(value, doc, 'headers[' + i + ']'));
  if (!headers.length) throw new TypeError('table needs headers');
  const rows = array(own(source, 'rows'), 'rows').map((row, i) => {
    const path = 'rows[' + i + ']';
    const cells = Array.isArray(row) ? row : own(record(row, path), 'cells');
    return Object.freeze(array(cells, path, headers.length).map((value, j) => cell(value, doc, path + '[' + j + ']')));
  });
  return { headers: Object.freeze(headers), rows: Object.freeze(rows) };
}

/** Snapshot a table and its live cell values.
 * @param {unknown} tableBlock @param {Options} [options] @returns {Plan}
 */
export function planTuiTableLowering(tableBlock, options = {}) {
  const { cols, ascii, doc } = settings(options);
  const block = record(tableBlock, 'table');
  if (own(block, 'type') !== 'table') throw new TypeError('expected a table');
  const { field, value } = resolve(block, doc, 'table');
  const source = record(value ?? own(block, 'content') ?? block, 'table content');
  return Object.freeze({ cols, ascii, field, ...table(source, doc) });
}
/** @param {string} glyph */
function width(glyph) {
  if (/\p{Emoji_Presentation}|\p{Emoji}\ufe0f|^[0-9*#]\ufe0f?\u20e3$/u.test(glyph)) return 2;
  let cells = 0;
  for (const char of glyph) {
    if (char === '\u115f' || !ZERO.test(char)) cells += WIDE.test(char) ? 2 : 1;
  }
  return cells;
}
/** @param {string} text */
function prepare(text) {
  // Wrap interior spaces with the next glyph.
  const safe = text.replace(ESCAPE, (match) =>
    [...match].map((char) => '\\u{' + char.codePointAt(0).toString(16) + '}').join(''));
  const parts = [];
  let space = '';
  for (const { segment } of GRAPHEMES.segment(safe)) {
    if (segment === ' ') { space = ' '; continue; }
    parts.push({ text: space + segment, cells: space.length + width(segment) });
    space = '';
  }
  return parts;
}
/** @param {ReturnType<typeof prepare>} parts @param {number} size */
function wrap(parts, size) {
  const lines = [];
  let text = '', used = 0;
  for (const part of parts) {
    if (used + part.cells > size) {
      lines.push(' ' + text + ' '.repeat(size - used + 1));
      text = '';
      used = 0;
    }
    text += part.text;
    used += part.cells;
  }
  lines.push(' ' + text + ' '.repeat(size - used + 1));
  return lines;
}
/** @param {Table} data @param {Grid} grid */
function layout({ headers, rows }, { cols, ascii }) {
  const widths = headers.map(() => 1);
  const preferred = widths.slice();
  const bands = [headers, ...rows].map((row) => row.map(({ text }, i) => {
    const parts = prepare(text);
    preferred[i] = Math.max(preferred[i], parts.reduce((sum, part) => sum + part.cells, 0));
    for (const part of parts) widths[i] = Math.max(widths[i], part.cells);
    return parts;
  }));
  let remaining = cols - 1 - widths.reduce((sum, size) => sum + size + 3, 0);
  if (remaining < 0) throw new RangeError('table columns exceed terminal width');
  while (remaining-- > 0) {
    const i = widths.reduce((best, size, j) => preferred[j] - size > preferred[best] - widths[best] ? j : best, 0);
    widths[i]++;
  }
  const [edge, horizontal] = ascii ? '|-' : '│─';
  const rule = (/** @type {string} */ [left, join, right]) =>
    left + widths.map((size) => horizontal.repeat(size + 2)).join(join) + right;
  return {
    widths, edge, top: rule(ascii ? '+++' : '┌┬┐'), middle: rule(ascii ? '+++' : '├┼┤'),
    bottom: rule(ascii ? '+++' : '└┴┘'), bands: bands.map((row) => row.map((parts, i) => wrap(parts, widths[i]))),
  };
}

/** @param {string[][]} row */
const height = (row) => Math.max(...row.map((lines) => lines.length));

/** Render at the plan width and style unless options override them.
 * @param {Plan} plan @param {Omit<Options, 'doc'>} [options]
 */
export function renderAlignedTuiTable(plan, options = {}) {
  const source = record(plan, 'plan');
  const { widths, edge, top, middle, bottom, bands } = layout(table(source, {}), settings(options, source));
  return [top, bands.map((row) => Array.from({ length: height(row) }, (_, i) =>
    edge + row.map((lines, j) => lines[i] ?? ' '.repeat(widths[j] + 2)).join(edge) + edge).join('\n'))
    .join('\n' + middle + '\n'), bottom].join('\n');
}

/** Audit borders and cells against live source values.
 * @param {unknown} sourceTable @param {unknown} rendered @param {Options} [options]
 * @returns {readonly Readonly<Finding>[]}
 */
export function auditTuiTableParity(sourceTable, rendered, options = {}) {
  /** @type {Finding[]} */ const findings = [];
  const add = (code, path, message) => findings.push(Object.freeze({ code, path, message }));
  let plan, grid;
  try {
    plan = planTuiTableLowering(sourceTable, options);
    grid = layout(plan, plan);
  } catch {
    add('source', 'table', 'invalid table or options');
    return Object.freeze(findings);
  }
  if (typeof rendered !== 'string' || !rendered) {
    add('rendered', 'lines', 'missing grid');
    return Object.freeze(findings);
  }
  const { widths, edge, top, middle, bottom, bands } = grid;
  const lines = rendered.split('\n'), actual = [[]];
  if (lines[0] !== top || lines.at(-1) !== bottom) add('border', 'lines', 'outer border differs');
  lines.forEach((line, i) => {
    const path = 'lines[' + i + ']';
    if (CONTROL.test(line)) add('control', path, 'unexpected control');
    if (!i || i === lines.length - 1) return;
    if (line === middle) actual.push([]);
    else {
      const parts = line.split(edge), cells = parts.slice(1, -1);
      if (parts[0] || parts.at(-1) || cells.length !== widths.length)
        add('border', path, 'invalid borders');
      actual.at(-1).push(cells);
    }
  });
  if (actual.length !== bands.length) add('row-count', 'rows', 'row count differs');
  bands.forEach((band, i) => {
    const row = actual[i], path = i ? 'rows[' + (i - 1) + ']' : 'headers';
    if (row?.length !== height(band)) add('row-height', path, 'line count differs');
    band.forEach((expected, j) => {
      const pad = ' '.repeat(widths[j] + 2);
      if (!row || expected.some((line, k) => row[k]?.[j] !== line)
        || row.some((line, k) => line[j] !== (expected[k] ?? pad))) {
        const bound = plan.field || (i ? plan.rows[i - 1][j] : plan.headers[j]).field;
        add(bound ? 'field-value' : i ? 'cell' : 'header', path + '[' + j + ']', 'source value differs');
      }
    });
  });
  return Object.freeze(findings.sort((a, b) =>
    a.path.localeCompare(b.path, 'en') || a.code.localeCompare(b.code, 'en')));
}
