import { fieldPath } from '../model/binding.js';
import { drawGroup, paneGroups } from './tui-bands.js';
import { wrap } from './tui-cells.js';
import { leads } from './tui-callout.js';
import { actionLabel, paneDestination } from './tui-destination.js';
import { detailRows, firstText, paneLabel } from './tui-detail.js';
import {
  ART, DESTINATION, INDENT, MEDIA, fieldRows, hang, headingRule, mediaMarker, validCols, validId,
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
 *   fieldKey?: string | null, binding?: Binding | null, block?: Block, area?: unknown,
 *   fallback?: { kind?: string, mediaType?: string, src?: unknown, alt?: string | null, caption?: unknown } | null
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
 * The words in a media pane's stand-in, `[image: …]`, as the frame draws them; the export's parity reads the same.
 * '' when there is nothing to name, which the frame draws as "Media unavailable". @param {TuiNode} node
 */
export function mediaStandIn(node) {
  const { block, fallback } = node;
  const caption = firstText([fallback?.caption, node.caption, block?.caption]);
  // A caption is not a description: one the label already shows reads once, below a stand-in that says so.
  const none = block?.decorative === true || block?.decorative === 'yes' ? 'decorative' : 'no description';
  // An image with an address but no alt is there, just unnamed: only one with nothing to show is unavailable.
  const shown = fallback?.mediaType === 'image' && firstText([fallback?.src, block?.src]);
  const alt = firstText([fallback?.alt, node.alt, block?.alt]);
  return alt || (caption && caption === firstText([paneLabel(node)]) && none) || caption || (shown ? none : '');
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
  const label = actionLabel(type, paneLabel(node));
  if (fallback?.kind === 'media' || MEDIA.has(type) || (node.binding ?? block?.binding)?.mode === 'media') {
    const alt = mediaStandIn(node) || 'Media unavailable';
    if (art?.length && art.every((row) => ART.test(row) && row.length <= cols)) rows.push(...art);
    else rows.push(...hang(mediaMarker(type) + alt + ']', cols));
  }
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
 * Draw one pane per node in input order: full width, one under another, or in a wide terminal side by side where Web
 * places blocks side by side (tui-bands.js; a node's `area` is its projected cells). The focused pane (the first
 * unless focusId is supplied) has a heavy border, `┏━┓`. Every row starts at one indent; a heading is underlined
 * by its level (tui-rows.js). Panes draw no block id. Field titles wrap to fit, while bare field keys occupy one
 * row. A width that cannot fit a row is refused before a frame is returned. Action labels appear in brackets,
 * `[ Learn more ]`. A bare fragment (`#`) or a link to the section root (`sectionId`) reads "→ top of page". `art`
 * draws a figure's half-block rows above its caption; a figure without them, or whose rows are wider than its pane,
 * keeps its `[image: alt]` stand-in.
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

  /** @param {TuiNode} node @param {number} width */
  const rows = (node, width) => node ? paneRows(node, width - 4 - INDENT.length, sectionId, fields,
    art && Object.hasOwn(art, node.id) ? art[node.id] : undefined).map((row) => row && INDENT + row) : [];
  const groups = tuiNodes.length ? paneGroups(tuiNodes, cols) : [{ columns: [[undefined]], widths: [cols] }];
  return groups.flatMap((group) => drawGroup(group, rows, (node) => !!node && node.id === focusId)).join('\n');
}
