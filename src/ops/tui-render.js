import { fieldPath } from '../model/binding.js';
import { attributionLine, blockWords } from '../model/block-words.js';
import { INDENT, leads } from './tui-callout.js';
import { hasText } from './tui-title.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{
 *   id: string, type?: string, title?: string, label?: string, heading?: string, text?: string,
 *   alt?: string, caption?: string,
 *   fieldKey?: string | null, binding?: Binding | null, block?: Block,
 *   fallback?: { kind?: string, alt?: string | null, caption?: unknown } | null
 * }} TuiNode */
/** @typedef {{ id: string, type?: string, fieldKey?: string | null, figure?: boolean, label?: string, alt?: string,
 *   detail?: readonly string[] }} ExpectedBlock */
/** @typedef {{ blocks: readonly ExpectedBlock[], focusId?: string }} ExpectedSpec */

const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const CONTROLS = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Mark}]/u;
const WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff]/u;
const WIDE_FORMS = /[\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const WIDE_SUPPLEMENT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}]/u;
const FIGURE = '[figure: ';
const FOCUS = '[focus]';

const validCols = (/** @type {number} */ cols) => Number.isSafeInteger(cols) && cols >= 8;
const validId = (/** @type {unknown} */ id) => typeof id === 'string' && id.trim().length > 0;
const idRow = (/** @type {string} */ id) => 'data-block-id=' + JSON.stringify(id)
  .replace(new RegExp(CONTROLS.source, 'gu'), (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const fieldRow = (/** @type {string} */ key) => `[field:${key}]`;

/** A fixed cell policy for snapshots. Box drawing and other East Asian ambiguous glyphs occupy one cell. */
function glyphWidth(/** @type {string} */ glyph) {
  if (/\p{Emoji_Presentation}|\u20e3|\p{Emoji}\ufe0f/u.test(glyph)) return 2;
  let cells = 0;
  for (const char of glyph) {
    if (!INVISIBLE.test(char)) cells += WIDE.test(char) || WIDE_FORMS.test(char) || WIDE_SUPPLEMENT.test(char) ? 2 : 1;
  }
  return cells;
}

function width(/** @type {string} */ text) {
  let cells = 0;
  for (const { segment } of GRAPHEMES.segment(text)) cells += glyphWidth(segment);
  return cells;
}

function firstText(/** @type {unknown[]} */ values) {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const text = value.replace(/[\s\p{White_Space}\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
    if (hasText(text)) return text;
  }
  return '';
}

/** Keep a space at a wrap point with the following glyph so removing pane padding recovers the text. */
function wrap(/** @type {string} */ text, /** @type {number} */ cols) {
  const lines = [];
  let line = '', used = 0, space = '';
  for (const { segment } of GRAPHEMES.segment(text)) {
    if (segment === ' ') {
      space = ' ';
      continue;
    }
    const cells = space.length + glyphWidth(segment);
    if (line && used + cells > cols) {
      lines.push(line);
      line = '';
      used = 0;
    }
    line += space + segment;
    used += cells;
    space = '';
  }
  lines.push(line);
  return lines;
}

/** The words a pane's label rows show. @param {TuiNode} node */
function paneLabel(node) {
  if (node.title === '') return '';
  const { block } = node;
  return firstText([node.title, node.label, node.heading, node.text, block?.heading, block?.text, block?.title,
    block?.label, node.id]) || 'Block';
}

/**
 * The words a pane shows below its label, each its own paragraph after a blank row: a callout's title and body and a
 * quote's text and attribution, less the one the label already shows. Other blocks have none.
 * @param {TuiNode} node @returns {string[]}
 */
export function paneDetail(node) {
  const parts = blockWords(node.block), label = paneLabel(node);
  if (!parts) return [];
  const { title, text, attribution } = parts;
  return [title, text, attribution && attributionLine(attribution)]
    .map((value) => firstText([value])).filter((value) => value && value !== label);
}

function fieldKey(/** @type {TuiNode} */ node) {
  const keys = [node.fieldKey, node.binding?.field, node.block?.binding?.field].filter((key) => key != null);
  const [key] = keys;
  if (keys.length && (!fieldPath(key) || keys.some((entry) => entry !== key)))
    throw new TypeError('a pane needs a consistent Document Field key');
  return key;
}

function paneRows(/** @type {TuiNode} */ node, /** @type {string | undefined} */ focusId, /** @type {number} */ cols) {
  const { id, block, fallback } = node;
  const rows = [idRow(id)];
  if (id === focusId) rows.push(FOCUS);
  const key = fieldKey(node);
  if (key) rows.push(fieldRow(key));

  const label = paneLabel(node), [lead, between] = leads(node.type ?? block?.type);
  if (label) rows.push(...wrap(label, cols).map((line) => lead + line));
  for (const words of paneDetail(node)) rows.push(between, ...wrap(words, cols).map((line) => lead + line));
  if (fallback?.kind === 'media' || MEDIA.has(node.type ?? block?.type)
    || (node.binding ?? block?.binding)?.mode === 'media') {
    const alt = firstText([fallback?.alt, node.alt, block?.alt, fallback?.caption, node.caption, block?.caption])
      || 'Media unavailable';
    rows.push(...wrap(FIGURE + alt + ']', cols).map((line, index) => index === 0 ? line : INDENT + line));
  }
  return rows;
}

/**
 * Draw one full-width pane per node in input order. The first pane has focus unless focusId is supplied.
 * Required IDs and badges are atomic rows. A width that cannot fit one is refused before a frame is returned.
 * @param {readonly TuiNode[]} tuiNodes @param {{ cols?: number, focusId?: string }} [opts] @returns {string}
 */
export function renderTuiFrame(tuiNodes, { cols = 80, focusId = tuiNodes?.[0]?.id } = {}) {
  if (!validCols(cols)) throw new RangeError('terminal cols must be an integer >= 8');
  if (!Array.isArray(tuiNodes) || [...tuiNodes].some((node) => !validId(node?.id)))
    throw new TypeError('terminal panes need non-empty block ids');
  const ids = new Set(tuiNodes.map(({ id }) => id));
  if (ids.size !== tuiNodes.length) throw new TypeError('terminal block ids must be unique');
  if ((ids.size || focusId !== undefined) && !ids.has(focusId)) throw new TypeError('focus needs an existing block');

  const rule = '─'.repeat(cols - 2);
  const top = `┌${rule}┐`, bottom = `└${rule}┘`;
  const frame = [];
  for (const node of tuiNodes) {
    frame.push(top);
    for (const row of paneRows(node, focusId, cols - 6)) {
      const remaining = cols - 4 - width(row);
      if (remaining < 0) throw new RangeError('a terminal pane row cannot fit at this width');
      frame.push(`│ ${row}${' '.repeat(remaining)} │`);
    }
    frame.push(bottom);
  }
  return (frame.length ? frame : [top, bottom]).join('\n');
}

/** @param {string} text @param {number} cols @param {(code: string, path: string, message: string) => void} add */
function readPanes(text, cols, add) {
  const panes = [];
  let pane;
  for (const [index, line] of text.split('\n').entries()) {
    const path = `lines[${index}]`;
    if (CONTROLS.test(line) || width(line) !== cols) {
      add('line-width', path, 'a pane line must occupy the requested cells and contain printable text');
      return;
    }
    if (!pane && /^┌─+┐$/u.test(line)) pane = [];
    else if (pane && /^└─+┘$/u.test(line)) {
      panes.push(pane);
      pane = undefined;
    } else if (pane && line.startsWith('│ ') && line.endsWith(' │')) pane.push(line.slice(2, -2).trimEnd());
    else {
      add('pane-border', path, 'a pane line is missing its border');
      return;
    }
  }
  if (pane) add('pane-border', 'lines', 'a pane is missing its closing border');
  else return panes;
}

/** @param {string[]} rows @param {ExpectedBlock} block @param {boolean} focused @returns {Finding | undefined} */
function checkPane(rows, { id, type, fieldKey, figure, label, alt, detail }, focused) {
  const finding = (code, message) => ({ code, path: id, message });
  let index = 0;
  if (rows[index++] !== idRow(id)) return finding('block-id', 'the block id is missing or out of order');
  if (focused && rows[index++] !== FOCUS) return finding('focus', 'the active block needs its focus indicator');
  if (fieldKey && rows[index++] !== fieldRow(fieldKey))
    return finding('field', 'the block needs its exact field badge');

  const [lead, between] = leads(type);
  const led = (row) => row?.startsWith(lead);
  let title = '';
  while (led(rows[index])) title += rows[index++].slice(lead.length);
  if (label === undefined ? !hasText(title) : title !== firstText([label])) {
    return finding('label', 'the pane needs its full label');
  }
  const shown = [];
  while (rows[index] === between && led(rows[index + 1])) {
    let words = '';
    for (index++; led(rows[index]);) words += rows[index++].slice(lead.length);
    shown.push(words);
  }
  if (detail && (shown.length !== detail.length || shown.some((words, i) => words !== firstText([detail[i]])))) {
    return finding('detail', 'the pane needs every part: a callout\'s title and body, a quote\'s attribution');
  }
  const media = rows.slice(index);
  if (!figure && alt === undefined && !media.length) return;
  if ((figure || alt !== undefined) && media[0]?.startsWith(FIGURE)
    && media.slice(1).every((line) => line.startsWith(INDENT))) {
    const marker = media[0] + media.slice(1).map((line) => line.slice(INDENT.length)).join('');
    const description = marker.slice(FIGURE.length, -1);
    if (marker.endsWith(']') && hasText(description) && (alt === undefined || description === firstText([alt]))) return;
  }
  return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
}

/**
 * Return stable findings against independent expectations. Blocks are in pane order, with exact bindings.
 * A figure needs a visible fallback. An empty label expects no title row.
 * @param {string} text @param {number} cols @param {ExpectedSpec} expectedSpec @returns {Finding[]}
 */
export function validateTuiFrame(text, cols, expectedSpec) {
  const blocks = expectedSpec?.blocks;
  if (!Array.isArray(blocks) || [...blocks].some((block) => !validId(block?.id)
    || (block.fieldKey != null && !fieldPath(block.fieldKey))
    || (block.type !== undefined && typeof block.type !== 'string')
    || (block.figure !== undefined && typeof block.figure !== 'boolean')
    || (block.label !== undefined && typeof block.label !== 'string')
    || (block.alt !== undefined && typeof block.alt !== 'string')
    || (block.detail !== undefined
      && !(Array.isArray(block.detail) && block.detail.every((words) => typeof words === 'string')))))
    return [{ code: 'spec', path: 'blocks', message: 'expected blocks need ids and valid marker expectations' }];
  const ids = new Set(blocks.map(({ id }) => id));
  const { focusId = blocks[0]?.id } = expectedSpec;
  if (ids.size !== blocks.length || ((ids.size || focusId !== undefined) && !ids.has(focusId)))
    return [{ code: 'spec', path: 'focusId', message: 'expected blocks need unique ids and an existing focus target' }];
  if (!validCols(cols) || typeof text !== 'string' || !text)
    return [{ code: 'frame', path: 'lines', message: 'a terminal frame needs text and valid cols' }];

  /** @type {Finding[]} */ const findings = [];
  const panes = readPanes(text, cols, (code, path, message) => findings.push({ code, path, message }));
  if (!panes) return findings;
  if (panes.length !== Math.max(1, blocks.length) || (!blocks.length && panes[0].length))
    return [{ code: 'pane-count', path: 'blocks', message: 'the frame must contain exactly the expected panes' }];
  blocks.forEach((block, i) => {
    const finding = checkPane(panes[i], block, block.id === focusId);
    if (finding) findings.push(finding);
  });
  return findings;
}
