import { fieldPath } from '../model/binding.js';
import { copyData } from '../model/intent.js';

/** @typedef {'plain' | 'sgr'} Format */
/** @typedef {{ cols?: number, maxLines?: number, focusId?: string, values?: object }} Options */
/** @typedef {Readonly<{ field: string, value: string }>} Field */
/** @typedef {Readonly<{ id: string, body: string, sgr: 0 | 1 | 7, fields: readonly Field[] }>} Block */
/** @typedef {Readonly<{ format: Format, cols: number, maxLines: number | null, blocks: readonly Block[],
 *   text: string }>} Artifact */
/** @typedef {Readonly<{ code: string, path: string, message: string }>} Finding */

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const wide = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f]/u;
const wideForms = /[\uff01-\uff60\uffe0-\uffe6\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}]/u;
const ideographs = /[\u{20000}-\u{3fffd}]/u;
const hidden = /[\p{Default_Ignorable_Code_Point}\p{Mark}\u1160-\u11ff\ud7b0-\ud7ff]/u;
const unsafe = /[\p{Cc}\p{Bidi_Control}\p{Cs}\u2028\u2029]/gu;
const osc = /(?:\x1b\]|\x9d)[\s\S]*?(?:\x07|\x1b\\|\x9c|$)/;
const commands = /(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[\s\S]*?(?:\x1b\\|\x9c|$)/;
const csi = /(?:\x1b\[|\x9b)[0-?\x00-\x1a\x1c-\x1f\x7f]*[ -/\x00-\x1a\x1c-\x1f\x7f]*[@-~]?/;
const escapes = new RegExp([osc, commands, csi, /\x1b[ -/]*[0-~]?/].map((part) => part.source).join('|'), 'g');

/** @param {string} value */
function clean(value) {
  return value.replace(escapes, '').replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/\t/g, ' ')
    .replace(unsafe, (char) => char === '\n' ? '\n' : '');
}

/** Ambiguous glyphs occupy one cell. @param {string} glyph */
function cells(glyph) {
  if (/\p{Emoji_Presentation}|\u20e3|\p{Emoji}\ufe0f/u.test(glyph)) return 2;
  let width = 0;
  for (const char of glyph) {
    if (!hidden.test(char)) width += wide.test(char) || wideForms.test(char) || ideographs.test(char) ? 2 : 1;
  }
  return width;
}

/** @param {string} text @param {number} cols @param {number | null} [limit] */
function wrap(text, cols, limit) {
  const lines = [];
  let line = '', used = 0, ellipsisEnd = 0;
  for (const { segment } of graphemes.segment(text)) {
    const size = cells(segment);
    if (segment === '\n' || used + size > cols) {
      if (lines.length + 1 === limit) return [...lines, line.slice(0, ellipsisEnd) + '…'];
      lines.push(line);
      line = '';
      used = 0;
      ellipsisEnd = 0;
    }
    if (segment === '\n' || !size) continue;
    if (size > cols) throw new RangeError('Grapheme exceeds the column budget');
    line += segment;
    used += size;
    if (used < cols) ellipsisEnd = line.length;
  }
  lines.push(line);
  return lines;
}

/** @param {unknown} input @param {PropertyKey} key @param {boolean} [required] @returns {any} */
function own(input, key, required = false) {
  if (input === null || typeof input !== 'object') return;
  const slot = Object.getOwnPropertyDescriptor(input, key);
  if (slot ? !Object.hasOwn(slot, 'value') : required) throw new TypeError('Expected dense own data');
  return slot?.value;
}

/** @param {unknown} input @returns {unknown[]} */
function list(input) {
  const length = own(input, 'length');
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype ||
    !Number.isSafeInteger(length) || Reflect.ownKeys(input).length !== length + 1)
    throw new TypeError('Expected dense plain arrays');
  return Array.from({ length }, (_, index) => own(input, index, true));
}

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path} ${message}`);
}

/** Canonical JSON with escaped controls. @param {unknown} value */
function encode(value) {
  return JSON.stringify(copyData(value ?? null, 'value', invalid))
    .replace(unsafe, (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** @param {unknown} value @param {Set<unknown>} [ancestors] @returns {string} */
function copyText(value, ancestors = new Set()) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (!value || typeof value !== 'object') return '';
  if (ancestors.has(value)) throw new TypeError('TUI copy must be acyclic');
  ancestors.add(value);
  const blocks = own(value, 'blocks');
  const text = Array.isArray(value) ? list(value).map((part) => copyText(part, ancestors)).join('')
    : blocks !== undefined ? list(blocks).map((part) => copyText(part, ancestors)).join('\n')
    : copyText(own(value, 'text') ?? own(value, 'content') ?? own(value, 'alt') ?? own(value, 'src'), ancestors);
  ancestors.delete(value);
  return text;
}

/** @param {unknown} source @param {Set<unknown>} [ancestors] @returns {unknown[]} */
function leaves(source, ancestors = new Set()) {
  if (ancestors.has(source)) throw new TypeError('TUI blocks must be acyclic');
  if (Object.hasOwn(Object(source), 'sections') && Object.hasOwn(Object(source), 'blocks'))
    throw new TypeError('Input declares both sections and blocks');
  ancestors.add(source);
  const children = own(source, 'sections') ?? own(source, 'blocks');
  const rows = children === undefined ? [source] : list(children).flatMap((child) => leaves(child, ancestors));
  ancestors.delete(source);
  return rows;
}

/** @param {unknown} node @param {unknown} values @param {unknown} focusId @returns {Block} */
function blockOf(node, values, focusId) {
  const block = own(node, 'block') ?? node;
  const id = own(node, 'id');
  if (typeof id !== 'string') throw new TypeError('Expected a string ID');
  const type = own(block, 'type');
  const binding = own(block, 'binding') ?? own(node, 'binding');
  const bound = own(binding, 'field') ?? own(node, 'fieldKey');
  const refs = [own(block, 'boundFieldRefs'), own(own(block, 'intent'), 'boundFieldRefs')];
  const keys = new Set(refs.flatMap((ref) => ref === undefined ? [] : list(ref))
    .map((ref) => typeof ref === 'string' ? ref : own(ref, 'field')));
  if (bound != null) keys.add(bound);
  const fallback = own(node, 'fallback');
  const content = own(block, 'content');
  const body = clean(copyText(own(block, 'heading') ?? own(block, 'text') ?? own(block, 'label') ??
    own(block, 'title') ?? own(block, 'body') ?? own(fallback, 'caption') ?? own(fallback, 'alt') ?? content ??
    own(block, 'caption') ?? own(block, 'alt') ?? own(node, 'title')));
  const fields = [...keys].map((field) => {
    const path = fieldPath(field);
    if (!path || clean(field) !== field) throw new TypeError('Expected a safe field path');
    const value = path.reduce((parent, key) => Array.isArray(parent) ? undefined : own(parent, key), values);
    const resolved = field === bound ? (values === undefined ? content ?? own(block, 'href') : value) ??
      own(binding, 'fallback') : value;
    return Object.freeze({ field, value: encode(resolved) });
  }).sort((a, b) => a.field < b.field ? -1 : 1);
  const sgr = id === focusId ? 7 : type === 'heading' ? 1 : 0;
  return Object.freeze({ id: encode(id), body, sgr, fields: Object.freeze(fields) });
}

/** @param {Omit<Artifact, 'text'>} data */
function render({ blocks, format, cols, maxLines }) {
  if (!Number.isSafeInteger(cols) || cols < 2) throw new RangeError('cols must be an integer >= 2');
  if (maxLines !== null && (!Number.isSafeInteger(maxLines) || maxLines < 1))
    throw new RangeError('maxLines must be a positive integer');
  if ((format !== 'plain' && format !== 'sgr') || !Array.isArray(blocks) || !blocks.length)
    throw new TypeError('Expected a format and at least one block');
  const ids = new Set();
  const rows = (value, sgr, limit = null) => wrap(value, cols, limit).map((line) =>
    line && format === 'sgr' && sgr ? `\x1b[${sgr}m${line}\x1b[0m` : line);
  return blocks.map(({ id, body, sgr, fields }) => {
    const key = JSON.parse(id);
    const name = typeof key === 'string' ? clean(key).replace(/\n/g, ' ').trim() : '';
    if (![...name].some((char) => char.trim() && !hidden.test(char)) || ids.has(name) || encode(key) !== id ||
      typeof body !== 'string' || clean(body) !== body || ![0, 1, 7].includes(sgr) || !Array.isArray(fields))
      throw new TypeError('Expected unique visible IDs and printable copy');
    ids.add(name);
    let previous = '';
    const bindings = fields.flatMap(({ field, value }) => {
      if (!fieldPath(field) || clean(field) !== field || field <= previous || typeof value !== 'string')
        throw new TypeError('Invalid or unordered field data');
      previous = field;
      const parsed = JSON.parse(value);
      if (value !== encode(parsed)) throw new TypeError('Expected canonical field values');
      const display = parsed === null ? '(unset)' : clean(copyText(parsed));
      return rows(`doc.${field} = ${display}`, 4);
    });
    return [...rows(`[${name}]`, 2), ...(body ? rows(body, sgr, maxLines) : []), ...bindings].join('\n');
  }).join('\n\n');
}

/** @param {unknown} input @param {Options} options @param {Format} format @returns {Artifact} */
function serialize(input, options, format) {
  const source = own(input, 'stage') === 2 ? own(own(own(input, 'overlays'), 'tui'), 'candidate') : input;
  const doc = own(source, 'doc') ?? source;
  const values = own(options, 'values') ?? own(source, 'values') ?? own(doc, 'fields');
  const cols = own(options, 'cols') ?? own(source, 'cols') ?? 80;
  const maxLines = own(options, 'maxLines') ?? null;
  const focusId = own(options, 'focusId');
  const nodes = own(source, 'nodes');
  const blocks = Object.freeze((nodes === undefined ? leaves(doc) : list(nodes))
    .map((node) => blockOf(node, values, focusId)));
  const data = { blocks, cols, format, maxLines };
  return Object.freeze({ ...data, text: render(data) });
}

/** Export ordered blocks or TUI nodes, including Stage 1 snapshots and Stage 2 TUI overlays.
 * maxLines clips prose per block. IDs and field values in the block record are canonical JSON strings.
 * @param {unknown} input @param {Options} [options]
 */
export function exportTuiPlainText(input, options = {}) {
  return serialize(input, options, 'plain');
}

/** Use only per-line monochrome SGR attributes. @param {unknown} input @param {Options} [options] */
export function exportTuiStyledFrame(input, options = {}) {
  return serialize(input, options, 'sgr');
}

/** Verify both emitted texts, then compare ordered block IDs and typed Document Field values per block.
 * @param {unknown} checkpoint @param {unknown} candidate
 */
export function verifyTuiExportParity(checkpoint, candidate) {
  /** @type {Finding[]} */ const findings = [];
  const add = (code, path, message) => findings.push(Object.freeze({ code, path, message }));
  const inspect = (input, path) => {
    try {
      const data = copyData(input, path, invalid);
      if (data.text === render(data)) return /** @type {Artifact} */ (data);
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError)) throw error;
    }
    add('artifact', path, 'Invalid block record or mismatched text');
  };
  const safe = inspect(checkpoint, 'checkpoint');
  const next = inspect(candidate, 'candidate');
  if (safe && next) {
    const blocks = new Map(next.blocks.map((block) => [block.id, block]));
    if (safe.blocks.length !== next.blocks.length || safe.blocks.some(({ id }, i) => id !== next.blocks[i]?.id))
      add('reading-order', 'candidate.blocks', 'Candidate changed the block sequence');
    for (const [i, { id, fields }] of safe.blocks.entries()) {
      const projected = blocks.get(id);
      if (projected && JSON.stringify(fields) !== JSON.stringify(projected.fields))
        add('field-value', `checkpoint.blocks[${i}].fields`, 'Candidate changed field paths or values');
    }
  }
  return Object.freeze({ ok: findings.length === 0, findings: Object.freeze(findings) });
}
