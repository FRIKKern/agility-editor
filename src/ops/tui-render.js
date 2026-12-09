import { fieldPath } from '../model/binding.js';
import { width, wrap } from './tui-cells.js';
import { leads } from './tui-callout.js';
import { selectBorderCharset } from './tui-chrome.js';
import { actionLabel, paneDestination } from './tui-destination.js';
import { detailRows, firstText, paneLabel } from './tui-detail.js';
import {
  ART, DESTINATION, FIGURE, INDENT, MEDIA, fieldRows, hang, headingRule, validCols, validId,
} from './tui-rows.js';

export { paneDetail } from './tui-detail.js';
export { paneList } from './tui-list.js';
export { paneExpectation, validateTuiFrame } from './tui-frame-check.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {import('./tui-rows.js').FieldTitles} FieldTitles */
/** @typedef {{
 *   id: string, type?: string, title?: string, label?: string, heading?: string, text?: string,
 *   alt?: string, caption?: string, href?: unknown,
 *   fieldKey?: string | null, binding?: Binding | null, block?: Block,
 *   fallback?: { kind?: string, alt?: string | null, caption?: unknown } | null
 * }} TuiNode */
/** @typedef {Readonly<Record<string, readonly string[]>>} ArtRows a figure pane's art rows, by block id */
/** @typedef {import('./tui-frame-check.js').ExpectedBlock} ExpectedBlock */
/** @typedef {import('./tui-frame-check.js').ExpectedSpec} ExpectedSpec */

function fieldKey(/** @type {TuiNode} */ node) {
  const keys = [node.fieldKey, node.binding?.field, node.block?.binding?.field].filter((key) => key != null);
  const [key] = keys;
  if (keys.length && (!fieldPath(key) || keys.some((entry) => entry !== key)))
    throw new TypeError('a pane needs a consistent Document Field key');
  return key;
}

/**
 * A pane's rows from its left edge, in Web's order: the field badge, the image's stand-in above its caption, the
 * label (a heading's underlined), the link's destination, then the detail paragraphs and list items. A figure with
 * art rows (half-blocks, tui-figure-art.js) draws them in place of its stand-in.
 * @param {TuiNode} node @param {number} cols @param {string} [sectionId] @param {FieldTitles} [fields]
 * @param {readonly string[]} [art]
 */
function paneRows(node, cols, sectionId, fields, art) {
  // A pane draws no block id: the frame maps panes to blocks by order, and a reader never wrote the id.
  const { block, fallback } = node;
  const rows = [];
  const key = fieldKey(node);
  if (key) rows.push(...fieldRows(key, cols, fields));

  const type = node.type ?? block?.type, [lead] = leads(type);
  if (fallback?.kind === 'media' || MEDIA.has(type) || (node.binding ?? block?.binding)?.mode === 'media') {
    const alt = firstText([fallback?.alt, node.alt, block?.alt, fallback?.caption, node.caption, block?.caption])
      || 'Media unavailable';
    if (art?.length && art.every((row) => ART.test(row) && row.length <= cols)) rows.push(...art);
    else rows.push(...hang(FIGURE + alt + ']', cols));
  }
  const label = actionLabel(type, paneLabel(node));
  if (label) {
    const lines = wrap(label, cols - lead.length);
    rows.push(...lines.map((line) => lead + line));
    if (type === 'heading') rows.push(headingRule(block?.level, lines));
  }
  const destination = paneDestination(node, sectionId);
  if (destination) rows.push(...hang(destination, cols, DESTINATION));
  for (const row of detailRows(node, cols)) rows.push(row);
  return rows;
}

/**
 * Draw one full-width pane per node in input order. The focused pane (the first unless focusId is supplied) has a
 * heavy border, `┏━┓`. Every row starts at one indent; a heading is underlined by its level (tui-rows.js). Panes draw
 * no block id. Field titles wrap to fit, while bare field keys occupy one row. A width that cannot fit a row is
 * refused before a frame is returned. Action labels appear in brackets, `[ Learn more ]`. A bare fragment
 * (`#`) or a link to the section root (`sectionId`) reads "→ top of page". `art` draws a figure's half-block rows
 * above its caption; a figure without them keeps its `[figure: alt]` stand-in.
 * @param {readonly TuiNode[]} tuiNodes
 * @param {{ cols?: number, focusId?: string, sectionId?: string, fields?: FieldTitles, art?: ArtRows }} [opts]
 * @returns {string}
 */
export function renderTuiFrame(tuiNodes, { cols = 80, focusId = tuiNodes?.[0]?.id, sectionId, fields, art } = {}) {
  if (!validCols(cols)) throw new RangeError('terminal cols must be an integer >= 8');
  if (!Array.isArray(tuiNodes) || [...tuiNodes].some((node) => !validId(node?.id)))
    throw new TypeError('terminal panes need non-empty block ids');
  const ids = new Set(tuiNodes.map(({ id }) => id));
  if (ids.size !== tuiNodes.length) throw new TypeError('terminal block ids must be unique');
  if ((ids.size || focusId !== undefined) && !ids.has(focusId)) throw new TypeError('focus needs an existing block');

  const frame = [];
  const pane = (/** @type {boolean} */ focused, /** @type {readonly string[]} */ rows) => {
    const { topLeft, topRight, bottomLeft, bottomRight, horizontal, vertical } = selectBorderCharset({ focused });
    const rule = horizontal.repeat(cols - 2);
    frame.push(topLeft + rule + topRight);
    for (const content of rows) {
      const row = content && INDENT + content, remaining = cols - 4 - width(row);
      if (remaining < 0) throw new RangeError('a terminal pane row cannot fit at this width');
      frame.push(`${vertical} ${row}${' '.repeat(remaining)} ${vertical}`);
    }
    frame.push(bottomLeft + rule + bottomRight);
  };
  for (const node of tuiNodes) {
    const drawn = art && Object.hasOwn(art, node.id) ? art[node.id] : undefined;
    const rows = paneRows(node, cols - 4 - INDENT.length, sectionId, fields, drawn);
    pane(node.id === focusId, rows);
  }
  if (!tuiNodes.length) pane(false, []);
  return frame.join('\n');
}
