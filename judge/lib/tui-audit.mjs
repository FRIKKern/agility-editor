import { types } from 'node:util';

const VIEWPORTS = ['80x24', '100x30', '120x40'];
const SGR = /\x1b\[([\d;:]*)m/g;
const MONO = new Set(['0', '1', '2', '3', '4', '7']);
const PALETTE = /^(?:3[0-8]|4[0-8]|9[0-7]|10[0-7])$/;
const UNSAFE = /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u;
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\p{Mark}\p{Cc}\p{Cs}]/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Mark}]/u;
const WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff]/u;
const WIDE_FORMS = /[\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const WIDE_SUPPLEMENT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}]/u;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const FIELD = /^[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*$/;
const ACCESSOR = Symbol();

/** @typedef {{field: string, value: string}} Field */
/** @typedef {{id: string, text: string, fields: Field[]}} Block */
/** @typedef {{blockId?: string, field?: string, measured?: number, limit?: number}} Details */
/** @typedef {(code: string, path: string, details?: Details) => void} Report */

function record(value) {
  if (value === null || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function data(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor) return undefined;
  return Object.hasOwn(descriptor, 'value') ? descriptor.value : ACCESSOR;
}

const own = (value, key) => record(value) ? data(value, key) : undefined;
const normalize = (/** @type {string} */ value) => value.normalize().replace(/\s+/gu, ' ').trim();
const visible = (/** @type {unknown} */ value) => typeof value === 'string' && VISIBLE.test(value);

function list(value) {
  if (types.isProxy(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  const items = [];
  const length = data(value, 'length');
  for (let index = 0; index < length; index++) {
    const item = data(value, index);
    if (item === undefined || item === ACCESSOR) return null;
    items.push(item);
  }
  return items;
}

/** @param {unknown} source @param {Report} fail @returns {Block[]} */
function readSource(source, fail) {
  const rows = list(own(source, 'blocks'));
  if (!rows?.length) {
    fail('invalid-source', 'source.blocks');
    return [];
  }
  const ids = new Set();
  const blocks = [];
  for (const [index, row] of rows.entries()) {
    const path = `source.blocks[${index}]`;
    const id = own(row, 'id'), text = own(row, 'text');
    if (!visible(id) || UNSAFE.test(id) || ids.has(id) || !visible(text) || UNSAFE.test(normalize(text))) {
      fail('invalid-block', path);
      continue;
    }
    ids.add(id);
    const bindings = own(row, 'fields');
    const fields = [];
    const entries = bindings === undefined ? [] : list(bindings);
    if (!entries) fail('invalid-fields', `${path}.fields`, { blockId: id });
    const keys = new Set();
    for (const [offset, binding] of (entries ?? []).entries()) {
      const field = own(binding, 'field'), value = own(binding, 'value');
      const display = Number.isFinite(value) || typeof value === 'boolean' ? String(value) : value;
      if (typeof field !== 'string' || !FIELD.test(field) || keys.has(field)
        || !visible(display) || UNSAFE.test(normalize(display))) {
        fail('invalid-field', `${path}.fields[${offset}]`, { blockId: id });
        continue;
      }
      keys.add(field);
      fields.push({ field, value: normalize(display) });
    }
    blocks.push({ id, text: normalize(text), fields });
  }
  return blocks;
}

/** Apply the renderer's cell policy after canonical composition. @param {string} text */
function cells(text) {
  let width = 0;
  for (const { segment } of GRAPHEMES.segment(text.normalize())) {
    if (/\p{Emoji_Presentation}|\u20e3|\p{Emoji}\ufe0f/u.test(segment)) width += 2;
    else for (const char of segment) {
      if (INVISIBLE.test(char)) continue;
      width += WIDE.test(char) || WIDE_FORMS.test(char) || WIDE_SUPPLEMENT.test(char) ? 2 : 1;
    }
  }
  return width;
}

/** @param {string} line @param {string} path @param {Report} fail */
function printable(line, path, fail) {
  const text = line.replace(SGR, (_match, parameters) => {
    const parts = (parameters || '0').split(';').map((part) => part.replace(/^0+(?=\d)/, ''));
    if (parts.some((part) => PALETTE.test(part.split(':')[0]))) fail('sgr-colour', path);
    else if (parts.some((part) => !MONO.has(part))) fail('unsupported-sgr', path);
    return '';
  });
  if (UNSAFE.test(text)) fail('unsafe-control', path);
  return text;
}

// The right boundary excludes suffixes such as the rest of a number, URL or identifier.
const END = /^(?:$|[ \n)\]}!?;]|[.,:](?=$|[ \n]))/u;
const LEADER = /^(?:#{1,6}|[-+*•]|\d+[.)]) $/u;

/** @param {string} content @param {boolean} [lineStart] */
function phraseFinder(content, lineStart = false) {
  const flat = content.replaceAll('\n', ' ');
  return (/** @type {string} */ expected, from = 0) => {
    for (let at = flat.indexOf(expected, from); at >= 0; at = flat.indexOf(expected, at + 1)) {
      const end = at + expected.length;
      const previous = content[at - 1];
      const starts = !at || previous === '\n' || (lineStart
        ? LEADER.test(content.slice(content.lastIndexOf('\n', at - 1) + 1, at)) : /[ ([{]/u.test(previous));
      if (starts && END.test(content.slice(end, end + 2))) return at;
    }
    return -1;
  };
}

/** @param {string} content @param {Block} block @param {string} path @param {Report} fail */
function checkFields(content, block, path, fail) {
  const find = phraseFinder(content);
  const offsets = new Map();
  for (const { field, value } of block.fields) {
    const at = find(value, offsets.get(value));
    if (at < 0) fail('missing-field-value', path, { blockId: block.id, field });
    else offsets.set(value, at + value.length);
  }
}

/** @param {string[]} lines @param {Block[]} blocks @param {string} path @param {Report} fail */
function checkPlain(lines, blocks, path, fail) {
  const content = lines.map(normalize).join('\n');
  const find = phraseFinder(content, true);
  let cursor = 0;
  const anchors = [];
  for (const block of blocks) {
    const start = find(block.text, cursor);
    if (start >= 0) {
      anchors.push({ block, start: content.lastIndexOf('\n', start - 1) + 1 });
      cursor = start + block.text.length;
    } else fail(find(block.text) >= 0 ? 'reading-order' : 'missing-text', path, { blockId: block.id });
  }
  for (const [index, { block, start }] of anchors.entries()) {
    checkFields(content.slice(start, anchors[index + 1]?.start), block, path, fail);
  }
}

/** @param {string[]} rows */
function paneContent(rows) {
  const parts = [];
  for (const row of rows.slice(1)) {
    if (/^\[(?:focus|field:[^\]]+)\]$/.test(row)) continue;
    if (row.startsWith('  ') && parts.length) parts[parts.length - 1] += row.slice(2);
    else parts.push(row.startsWith('  ') ? row.slice(2) : row);
  }
  return parts.map((part) => normalize(part.replace(/^\[figure: (.*)\]$/u, '$1'))).join('\n');
}

/** @param {string[]} lines @param {Block[]} blocks @param {string} path @param {Report} fail */
function checkPanes(lines, blocks, path, fail) {
  const panes = [];
  let rows;
  for (const [index, line] of lines.entries()) {
    if (!rows && /^┌─+┐$/u.test(line)) rows = [];
    else if (rows && /^└─+┘$/u.test(line) && rows[0]?.startsWith('data-block-id=')) {
      panes.push(rows);
      rows = undefined;
    } else if (rows && line.startsWith('│ ') && line.endsWith(' │')) rows.push(line.slice(2, -2).trimEnd());
    else {
      fail('invalid-pane', `${path}.lines[${index}]`);
      return;
    }
  }
  if (rows) fail('invalid-pane', path);
  if (panes.length !== blocks.length) fail('pane-count', path);
  for (const [index, block] of blocks.entries()) {
    const pane = panes[index];
    const details = { blockId: block.id };
    if (!pane || pane[0] !== 'data-block-id=' + JSON.stringify(block.id)) {
      fail('reading-order', path, details);
      continue;
    }
    const content = paneContent(pane);
    if (phraseFinder(content)(block.text) < 0) fail('missing-text', path, details);
    checkFields(content, block, path, fail);
  }
}

/**
 * Audit { source: { blocks }, viewports }, using independently authored blocks in reading order.
 * Each block has id, text, and optional fields with a field path and its resolved display value.
 * The three viewport keys map to complete LF-delimited output strings, including scrollable rows.
 * Plain blocks start on a new line, with optional heading/list markers, and wrap at spaces.
 * Boxed output uses the renderer's pane IDs and continuation indentation to recover hard wraps.
 * @param {unknown} evidence
 */
export function auditTuiSurface(evidence) {
  /** @type {Readonly<Details & { code: string, path: string, severity: 'blocking' }>[]} */
  const violations = [];
  /** @type {Report} */
  const fail = (code, path, details) => {
    violations.push(Object.freeze({ code, path, severity: 'blocking', ...details }));
  };
  const blocks = readSource(own(evidence, 'source'), fail);
  const captures = own(evidence, 'viewports');
  const viewports = [];
  for (const viewport of VIEWPORTS) {
    const path = `viewports.${viewport}`;
    const frame = own(captures, viewport);
    if (typeof frame !== 'string' || !frame) {
      fail('missing-capture', path);
      continue;
    }
    const [viewportCols, viewportRows] = viewport.split('x').map(Number);
    const lines = frame.replace(/\n$/, '').split('\n');
    let maxLineCols = 0;
    const output = lines.map((line, index) => {
      const at = `${path}.lines[${index}]`;
      const text = printable(line, at, fail);
      const measured = cells(text);
      maxLineCols = Math.max(maxLineCols, measured);
      if (measured > viewportCols) fail('line-width', at, { measured, limit: viewportCols });
      return text;
    });
    if (!output.some(visible)) fail('empty-capture', path);
    if (output[0].startsWith('┌')) checkPanes(output, blocks, path, fail);
    else checkPlain(output, blocks, path, fail);
    viewports.push(Object.freeze({ viewport, viewportCols, viewportRows, lineCount: lines.length, maxLineCols }));
  }
  const requiredFields = blocks.reduce((count, block) => count + block.fields.length, 0);
  const metrics = Object.freeze({ viewports: Object.freeze(viewports), requiredBlocks: blocks.length, requiredFields });
  const ok = violations.length === 0;
  const summary = `${viewports.length}/${VIEWPORTS.length} viewports audited, ${violations.length} violations`;
  return Object.freeze({ ok, violations: Object.freeze(violations), metrics, summary });
}
