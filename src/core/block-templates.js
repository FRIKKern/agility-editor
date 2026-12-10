import { BREAKPOINT_WIDTHS, selectFrame } from '../geometry/breakpoints.js';
import { suggestCompact } from '../geometry/derive.js';
import { isRecord } from '../model/binding.js';
import { isPinned, validateSection } from '../model/place.js';
import { applyBindingOp } from '../ops/binding.js';
import { OpRefused } from '../ops/place.js';
import { mint, mintGroup, reservedNames } from './block-template-ids.js';

/** @import { Area, Block, Frame, Place, Section } from '../model/types.js' */
/** @import { FieldSchema } from '../model/binding.js' */
/** @typedef {import('../ops/binding.js').BindingState<Section>} TemplateState */
/** @typedef {'wide' | 'compact'} TemplateFrame */
/** @typedef {{ rows: number, cols: number }} Size */
/** @typedef {{ block: string, field: FieldSchema, initialValue: string }} TemplateField */
/** @typedef {{ key: string, block: Omit<Block, 'id'> & { type: string }, wide: Area }} Member */
/** @typedef {{ frame?: TemplateFrame, width?: number, row?: number, col?: number, maxRows?: number }} Options */

const MAX_TRACKS = Number.MAX_SAFE_INTEGER - 1;
const COMPACT_COLS = 8;
const [MIN_WIDTH] = BREAKPOINT_WIDTHS;
const MAX_WIDTH = BREAKPOINT_WIDTHS.at(-1);

// One row per block; content grows it. A spare row by a tall block keeps the others together.
const COMPOSITIONS = [
  composition('hero', 'Hero', 'high', [
    { key: 'title', block: { type: 'heading', text: 'Introduce your page', level: 2 }, wide: [1, 1, 2, 21] },
    { key: 'intro', block: { type: 'paragraph', text: 'Explain what readers will find here.' }, wide: [2, 1, 3, 17] },
    { key: 'action', block: { type: 'action', label: 'Learn more', href: 'https://example.com/' },
      wide: [3, 1, 4, 9] },
  ]),
  composition('split-feature', 'Split feature', 'normal', [
    { key: 'title', block: { type: 'heading', text: 'Feature title', level: 2 }, wide: [1, 1, 2, 11] },
    { key: 'detail', block: { type: 'paragraph', text: 'Describe the feature.' }, wide: [2, 1, 3, 11] },
    { key: 'media', block: { type: 'figure', caption: 'Add a feature image' }, wide: [1, 12, 4, 23] },
  ]),
  composition('callout-card', 'Callout card', 'normal', [
    { key: 'message', block: { type: 'callout', title: 'Take note', text: 'Add a key detail.' }, wide: [1, 1, 2, 15] },
  ]),
  composition('metric-strip', 'Metric strip', 'normal', [
    { key: 'first', block: { type: 'paragraph', text: 'Metric one' }, wide: [1, 1, 2, 8] },
    { key: 'second', block: { type: 'paragraph', text: 'Metric two' }, wide: [1, 8, 2, 15] },
    { key: 'third', block: { type: 'paragraph', text: 'Metric three' }, wide: [1, 15, 2, 22] },
  ]),
  composition('list', 'List', 'normal', [
    { key: 'items', block: { type: 'list', items: ['First point', 'Second point', 'Third point'] },
      wide: [1, 1, 2, 15] },
  ]),
  composition('bound-form-group', 'Bound form group', 'normal', [
    { key: 'title', block: { type: 'heading', text: 'Form title', level: 2 }, wide: [1, 1, 2, 17] },
    { key: 'instructions', block: { type: 'paragraph', text: 'Add form instructions.' }, wide: [2, 1, 3, 17] },
    { key: 'form', block: { type: 'form', kind: 'questionnaire' }, wide: [3, 1, 4, 17] },
  ], [
    { block: 'title', field: { name: 'title', type: 'string', title: 'Form title' }, initialValue: 'Form title' },
    {
      block: 'instructions',
      field: { name: 'instructions', type: 'text', title: 'Form instructions' },
      initialValue: 'Add form instructions.',
    },
  ]),
];

function freezeMetadata(/** @type {object} */ value) {
  for (const entry of Object.values(value)) if (entry && typeof entry === 'object') freezeMetadata(entry);
  Object.freeze(value);
}

/** @param {string} id @param {string} title @param {'normal' | 'high'} priority
 * @param {Member[]} members @param {TemplateField[]} [fields]
 */
function composition(id, title, priority, members, fields) {
  let row = 1;
  const compact = members.map(({ wide: [top, , bottom] }) =>
    /** @type {Area} */ ([row, 1, row += bottom - top, COMPACT_COLS + 1]));
  const defaultSize = {
    wide: {
      rows: Math.max(...members.map(({ wide }) => wide[2])) - 1,
      cols: Math.max(...members.map(({ wide }) => wide[3])) - 1,
    },
    compact: { rows: row - 1, cols: COMPACT_COLS },
  };
  const metadata = { id, title, defaultSize, keepTogether: true, priority, ...(fields && { fields }) };
  freezeMetadata(metadata);
  const stems = members.map(({ key }) => `${id}-${key}`);
  return { metadata, members, stems, areas: { wide: members.map(({ wide }) => wide), compact } };
}

const CATALOG = Object.freeze(COMPOSITIONS.map(({ metadata }) => metadata));

/** Canonical preset metadata in picker order. Sizes are row and column track counts. */
export function listBlockTemplates() {
  return CATALOG;
}

/** IDs of the contiguous template members around the selected block, in saved order.
 * @param {Block[]} blocks @param {number} index
 */
export function templateGroupAt(blocks, index) {
  const { id } = blocks[index];
  const match = /^(.+)(-[1-9]\d*)$/.exec(id);
  const template = match && COMPOSITIONS.find(({ stems }) => stems.includes(match[1]));
  if (!template || template.stems.length === 1) return [id];
  const members = new Set(template.stems.map((stem) => stem + match[2]));
  let start = index, end = index + 1;
  while (start > 0 && members.has(blocks[start - 1].id)) start--;
  while (end < blocks.length && members.has(blocks[end].id)) end++;
  return blocks.slice(start, end).map((block) => block.id);
}

/** @param {unknown} value */
function isTrack(value) {
  return Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= MAX_TRACKS;
}

/** Existing fallback rows occupy a full-width track after the last explicit place (seam 1 rule 4).
 * @param {Section} section @param {Frame} frame @param {Frame} reference
 */
function existingPlaces(section, frame, reference) {
  const placed = isPinned(frame) ? frame.places : suggestCompact(section, reference, frame.cols);
  const occupied = Object.values(placed).map(({ area }) => area);
  const end = occupied.reduce((row, area) => Math.max(row, area[2]), 1);
  const [edge = 1] = occupied.map((area) => area[1]).sort((a, b) => a - b);
  let row = end;
  /** @type {Record<string, Place>} */ const fallback = {};
  for (const { id } of section.blocks) {
    if (Object.hasOwn(placed, id)) continue;
    /** @type {Area} */ const area = [row, 1, ++row, frame.cols + 1];
    Object.defineProperty(fallback, id, { value: { area }, enumerable: true });
    occupied.push(area);
  }
  return { placed, occupied, end, fallback, edge };
}

/** @param {Area} area @param {number} row @param {number} height */
function crossesRows([top, , bottom], row, height) {
  return top < row + height && row < bottom;
}

/** First row-major slot from the page's left `edge`. A row opens only at an occupied rectangle's bottom.
 * @param {Area[]} occupied @param {Size} size @param {number} maxRow @param {number} maxCol @param {number} edge
 * @returns {[number, number] | undefined}
 */
function firstSlot(occupied, { rows, cols }, maxRow, maxCol, edge) {
  const starts = [...new Set([1, ...occupied.map((area) => area[2])])].sort((a, b) => a - b);
  const byColumn = [...occupied].sort((a, b) => a[1] - b[1]);
  for (const row of starts) {
    if (row > maxRow) break;
    let col = edge;
    for (const area of byColumn) {
      if (!crossesRows(area, row, rows)) continue;
      if (col + cols <= area[1]) break;
      col = Math.max(col, area[3]);
    }
    if (col <= maxCol) return [row, col];
  }
}

/** @param {Section} section @param {Frame} frame @param {Frame} reference @param {Size} size
 * @param {Options} opts
 */
function planFrame(section, frame, reference, size, { row, col, maxRows }) {
  const maxRow = maxRows - size.rows + 1;
  const maxCol = frame.cols - size.cols + 1;
  const explicit = row !== undefined || col !== undefined;
  if (!isTrack(frame.cols) || maxRow < 1 || maxCol < 1
    || (explicit && (!isTrack(row) || !isTrack(col) || row > maxRow || col > maxCol))) {
    throw new OpRefused('template-bounds', 'the template is outside the grid bounds');
  }
  const { placed, occupied, end, fallback, edge } = existingPlaces(section, frame, reference);
  if (explicit && occupied.some((area) => crossesRows(area, row, size.rows)
    && area[1] < col + size.cols && col < area[3])) {
    throw new OpRefused('template-overlap', 'the template would overlap an existing block');
  }
  const slot = explicit ? /** @type {[number, number]} */ ([row, col])
    : firstSlot(occupied, size, maxRow, maxCol, Math.min(edge, maxCol));
  if (!slot) throw new OpRefused('template-bounds', 'there is no clean slot within the grid bounds');
  return { slot, places: { ...placed, ...(slot[0] + size.rows > end && fallback) } };
}

/**
 * Plans one local history gesture against a BindingState. Commit its state together and record its inverse once.
 * Apply only to the snapshot planned against. A refusal throws OpRefused before returning a plan.
 * Explicit coordinates are 1-based in the addressed frame; other pinned frames get the first available slot.
 * Widths follow the supported breakpoint range. With neither frame nor width use the reference.
 * @param {string} templateId @param {TemplateState} doc @param {Options} [opts]
 */
export function instantiateTemplate(templateId, doc, opts = {}) {
  const template = COMPOSITIONS.find(({ metadata }) => metadata.id === templateId);
  if (!template) throw new OpRefused('template', 'unknown block template');
  if (!isRecord(opts)) throw new OpRefused('template-bounds', 'template options must be an object');
  const { width, maxRows = MAX_TRACKS, row, col } = opts;
  if ((width !== undefined && (!Number.isFinite(width) || width < MIN_WIDTH || width > MAX_WIDTH))
    || !isTrack(maxRows)) {
    throw new OpRefused('template-bounds', 'the viewport or row limit is outside the supported bounds');
  }
  const section = doc?.section;
  if (!Array.isArray(section?.blocks) || !section.blocks.every((block) => typeof block?.id === 'string' && block.id)
    || !isRecord(doc.doc) || !Array.isArray(doc.schema?.fields) || validateSection(section).length) {
    throw new OpRefused('template-state', 'the template needs a valid place section and document fields');
  }
  const { frames } = section.layout;
  const refName = Object.keys(frames).find((name) => frames[name].ref === true);
  const inferred = width === undefined ? refName : selectFrame(width);
  const frame = opts.frame === undefined ? inferred : opts.frame;
  if ((frame !== 'wide' && frame !== 'compact') || !Object.hasOwn(frames, frame)) {
    throw new OpRefused('frame', 'the template needs a frame in this section');
  }

  const { metadata, members, stems, areas } = template;
  const names = reservedNames(doc);
  const blockIds = mintGroup(names, stems);
  let state = structuredClone(doc);
  for (const [name, original] of Object.entries(frames)) {
    if (name !== frame && !isPinned(original)) continue;
    const options = name === frame ? { row, col, maxRows } : { maxRows };
    const { slot: [top, left], places } = planFrame(section, original, frames[refName], metadata.defaultSize[name],
      options);
    for (const [index, [r0, c0, r1, c1]] of areas[name].entries()) {
      places[blockIds[index]] = { area: [top + (r0 - 1), left + (c0 - 1), top + (r1 - 1), left + (c1 - 1)] };
    }
    state.section.layout.frames[name].places = structuredClone(places);
  }
  for (const [index, { block }] of members.entries()) {
    /** @type {Block} */ const next = { ...structuredClone(block), id: blockIds[index] };
    if (next.type === 'form') {
      next.questions = [{ id: mint(names, `${next.id}-response`), type: 'text', prompt: 'Your response' }];
    }
    state.section.blocks.push(next);
  }

  const fieldNames = [];
  for (const { block, field, initialValue } of metadata.fields ?? []) {
    const name = mint(names, `${templateId}-${field.name}-field`);
    const bindBlockId = blockIds[members.findIndex(({ key }) => key === block)];
    state = applyBindingOp(state, { op: 'add-doc-field', field: { ...field, name }, bindBlockId, initialValue }).state;
    fieldNames.push(name);
  }
  return { label: `Inserted ${metadata.title}`, state, inverse: doc, blockIds, fieldNames, frame };
}
