import { BREAKPOINT_WIDTHS, selectFrame } from '../geometry/breakpoints.js';
import { compactSuggestion } from '../geometry/compact-policy.js';
import { isRecord } from '../model/binding.js';
import { frameAt, frameNames, isPinned, validateSection } from '../model/place.js';
import { isHeading } from '../model/reader-words.js';
import { OpRefused } from '../ops/place.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import { mint, mintGroup, reservedNames } from './block-template-ids.js';
import { isAdmittedComposition } from './composition-admission.js';

/** @import { Area, Block, Frame, Place, Section } from '../model/types.js' */
/** @typedef {import('../ops/binding.js').BindingState<Section>} TemplateState */
/** @typedef {'wide' | 'compact'} TemplateFrame */
/** @typedef {{ rows: number, cols: number }} Size */
/** @typedef {{ frame?: TemplateFrame, width?: number, row?: number, col?: number, maxRows?: number }} Options */

const MAX_TRACKS = Number.MAX_SAFE_INTEGER - 1;
const [MIN_WIDTH] = BREAKPOINT_WIDTHS;
const MAX_WIDTH = BREAKPOINT_WIDTHS.at(-1);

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

/**
 * The level a lone Heading takes where + Block puts it: 1 when no level-1 heading sits above that point, else a
 * sibling of the nearest heading above, never skipping; below the page's one level-1 title that is level 2. Nesting
 * deeper is the author's choice, in Level. Layout templates keep their own rule.
 * @param {readonly Block[]} blocks @param {number} end the index of the block the heading follows
 */
export function outlineLevel(blocks, end) {
  const above = blocks.slice(0, end + 1).filter(isHeading)
    .map(({ level }) => Math.min(6, Math.max(1, Math.round(typeof level === 'number' ? level : 2))));
  return above.includes(1) ? Math.max(2, /** @type {number} */ (above.at(-1))) : 1;
}

/** @param {unknown} value */
function isTrack(value) {
  return Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= MAX_TRACKS;
}

/**
 * The page's left edge: the leftmost column any placed box starts at, 1 with none. A new group starts there, so it
 * never sits left of the page's own content nor indents past a block the author pulled further left (the column
 * most boxes share would). Unplaced blocks' full-width fallback rows are not places and do not count.
 * @param {Record<string, Place>} places
 */
export function leftEdge(places) {
  const edge = Object.values(places).reduce((min, { area }) => Math.min(min, area[1]), Infinity);
  return edge === Infinity ? 1 : edge;
}

/** Existing fallback rows occupy a full-width track after the last explicit place (seam 1 rule 4).
 * @param {Section} section @param {Frame} frame @param {Frame} reference
 */
function existingPlaces(section, frame, reference) {
  const placed = isPinned(frame) ? frame.places : compactSuggestion(section, reference, frame.cols);
  const occupied = Object.values(placed).map(({ area }) => area);
  const end = occupied.reduce((row, area) => Math.max(row, area[2]), 1);
  const edge = leftEdge(placed);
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

/** First row-major slot from the page's left `edge` (leftEdge). A row opens only at an occupied rectangle's bottom.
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
 * A third-party composition comes as admitBlockTemplate's result (block-template-catalog.js), never as its id.
 * @param {string | import('./composition-admission.js').Composition} templateId @param {TemplateState} doc
 * @param {Options} [opts]
 */
export function instantiateTemplate(templateId, doc, opts = {}) {
  const template = isAdmittedComposition(templateId) ? templateId
    : COMPOSITIONS.find(({ metadata }) => metadata.id === templateId);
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
  if ((frame !== 'wide' && frame !== 'compact') || !frameAt(section, frame)) {
    throw new OpRefused('frame', 'the template needs a frame in this section');
  }

  const { metadata, members, stems, areas } = template;
  const names = reservedNames(doc);
  const blockIds = mintGroup(names, stems);
  const state = structuredClone(doc);
  for (const name of frameNames(section)) {
    const original = /** @type {Frame} */ (frameAt(section, name));
    if (name !== frame && !isPinned(original)) continue;
    const options = name === frame ? { row, col, maxRows } : { maxRows };
    const { slot: [top, left], places } = planFrame(section, original, frames[refName], metadata.defaultSize[name],
      options);
    for (const [index, [r0, c0, r1, c1]] of areas[name].entries()) {
      places[blockIds[index]] = { area: [top + (r0 - 1), left + (c0 - 1), top + (r1 - 1), left + (c1 - 1)] };
    }
    // A wide-only section's compact frame is stored here; the insert's place ops pin it (palette-insertion.js).
    const stored = state.section.layout.frames;
    if (!Object.hasOwn(stored, name)) stored[name] = structuredClone(original);
    stored[name].places = structuredClone(places);
  }
  // A level-1 title is the page's first heading only on a page with none yet; below one it takes level 2.
  const below = section.blocks.some(isHeading);
  for (const [index, { block }] of members.entries()) {
    /** @type {Block} */ const next = { ...structuredClone(block), id: blockIds[index] };
    if (below && next.level === 1) next.level = 2;
    if (next.type === 'form') {
      next.questions = [{ id: mint(names, `${next.id}-response`), type: 'text', prompt: 'Your response' }];
    }
    state.section.blocks.push(next);
  }
  return { label: `Inserted ${metadata.title}`, state, inverse: doc, blockIds, frame };
}
