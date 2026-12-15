// M2 Hands: import a plain Fluid grid descriptor into the editor's pinned placement frames.
import { acceptsFieldValue } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { isSectionVariant, validateSection } from '../model/place.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ block: Block, wide: Place, compact?: Place }} Item */
/** @typedef {[string, Place]} Placement */

const COLS = { wide: 24, compact: 8 };
const CONTENT = ['label', 'heading', 'text', 'src', 'alt', 'caption', 'href'];
const LINES = ['rowStart', 'colStart', 'rowEnd', 'colEnd'];
/** @param {unknown} id @returns {id is string} */
const idFits = (id) => typeof id === 'string' && !!id.trim() && id.trim() === id
  && id !== 'prototype' && !Object.hasOwn(Object.prototype, id);
const gridLine = (value) => Number.isSafeInteger(value) && value >= 1;

/** @param {string} path @param {string} message @returns {never} */
function refuse(path, message) {
  throw new OpRefused('fluid-import', `${path}: ${message}`, [{ code: 'fluid-import', path, message }]);
}

/** Snapshot plain data before inspecting any field, including fields outside the descriptor vocabulary. */
function snapshot(value, path) {
  try {
    return copyData(value, path, refuse);
  } catch (error) {
    if (error instanceof OpRefused) throw error;
    return refuse(path, 'expected plain, acyclic data');
  }
}

function record(value, keys, path) {
  if (!isDataRecord(value) || Object.keys(value).some((key) => !keys.includes(key)))
    refuse(path, 'expected a plain record with supported fields');
  return value;
}

function safeTarget(value, field) {
  if (/[\s\\<>"'\p{Cc}\p{Cf}]/u.test(value) || value.startsWith('//')) return false;
  if (/^[^/:?#]+(?:[/?#]|$)/.test(value)) return true;
  return acceptsFieldValue('url', value) && (field === 'href' || !/^(?:mailto|tel):/i.test(value));
}

/** @returns {Place} */
function readPlace(value, cols, path) {
  const fields = record(value, [...LINES, 'z', 'focal'], path);
  const area = /** @type {Area} */ (LINES.map((line) => fields[line]));
  const [top, left, bottom, right] = area;
  if (!area.every(gridLine) || top >= bottom || left >= right || right > cols + 1)
    refuse(path, 'expected an in-bounds area with increasing grid lines');
  const { z, focal } = fields;
  if (focal !== undefined && (!Array.isArray(focal) || focal.length !== 2
    || !focal.every((point) => typeof point === 'number' && point >= 0 && point <= 1)))
    refuse(`${path}.focal`, 'expected two coordinates in 0..1');
  return /** @type {Place} */ ({ area, ...(z !== undefined && { z }), ...(focal !== undefined && { focal }) });
}

/** @returns {Item} */
function readItem(value, path) {
  const fields = record(value, ['id', 'type', 'wide', 'compact', ...CONTENT], path);
  const { id, type } = fields;
  if (!idFits(id)) refuse(`${path}.id`, 'expected a safe block id');
  if (typeof type !== 'string' || !/^[a-z][a-z0-9-]*$/.test(type)) refuse(`${path}.type`, 'expected a block type');
  const block = /** @type {Block} */ ({ id, type });
  for (const field of CONTENT) {
    if (!Object.hasOwn(fields, field)) continue;
    const content = fields[field];
    if (typeof content !== 'string' || ((field === 'src' || field === 'href') && !safeTarget(content, field)))
      refuse(`${path}.${field}`, 'expected safe text');
    block[field] = content;
  }
  const wide = readPlace(fields.wide, COLS.wide, `${path}.wide`);
  const compact = fields.compact === undefined ? undefined : readPlace(fields.compact, COLS.compact, `${path}.compact`);
  return { block, wide, compact };
}

/** @param {Area} a @param {Area} b */
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** @param {Item} a @param {Item} b */
const byWidePosition = (a, b) => a.wide.area[0] - b.wide.area[0] || a.wide.area[1] - b.wide.area[1];

function endRow(top, height, id) {
  const bottom = top + height;
  if (!gridLine(bottom)) refuse(id, 'placement exceeds the safe row range');
  return bottom;
}

/** Give earlier entries priority. Scanning occupied boxes by top row finds the first available fit below a collision.
 * @param {Placement[]} entries
 */
function fitPlaces(entries) {
  /** @type {Area[]} */
  const occupied = [];
  for (const [id, { area }] of entries) {
    const height = area[2] - area[0];
    for (const prior of occupied) {
      if (prior[0] >= area[2]) break;
      if (!overlaps(area, prior)) continue;
      area[0] = prior[2];
      area[2] = endRow(area[0], height, id);
    }
    const at = occupied.findIndex((prior) => prior[0] > area[0]);
    if (at === -1) occupied.push(area);
    else occupied.splice(at, 0, area);
  }
  return Object.fromEntries(entries);
}

/** @param {Item[]} items */
function compactPlaces(items) {
  const places = fitPlaces(items.flatMap(({ block, compact }) => compact ? [[block.id, compact]] : []));
  let row = Object.values(places).reduce((end, { area }) => Math.max(end, area[2]), 1);
  for (const { block, wide, compact } of items) {
    if (compact) continue;
    const end = endRow(row, wide.area[2] - wide.area[0], block.id);
    places[block.id] = { area: [row, 1, end, COLS.compact + 1], ...(wide.focal && { focal: [...wide.focal] }) };
    row = end;
  }
  return places;
}

/** Fluid's background width is independent of its height settings and placement frames.
 * A normalized descriptor may already name the section variant.
 * @param {Record<string, unknown>} fields @returns {Section['variant']} */
function sectionVariant(fields) {
  const { bgWidth, variant } = fields;
  if (bgWidth !== undefined) {
    if (variant !== undefined) refuse('source', 'supply either bgWidth or variant');
    if (bgWidth === 'full-bleed') return 'wide';
    if (bgWidth === 'inset') return 'inset';
    refuse('source.bgWidth', 'expected full-bleed or inset');
  }
  if (variant === undefined) return;
  if (!isSectionVariant(variant)) refuse('source.variant', 'expected wide or inset');
  return variant;
}

/** Import a descriptor with one `blocks` or `items` list. Preserve its supplied order when requested.
 * With no compact box, a block stacks after the supplied compact boxes and keeps its wide height and focal point.
 * @param {unknown} source @param {{ preserveOrder?: boolean, allowEmpty?: boolean }} [options] @returns {Section}
 */
export function importFluidSection(source, options = {}) {
  const { preserveOrder = false, allowEmpty = false } = record(snapshot(options, 'options'),
    ['preserveOrder', 'allowEmpty'], 'options');
  if (typeof preserveOrder !== 'boolean') refuse('options.preserveOrder', 'expected a boolean');
  if (typeof allowEmpty !== 'boolean') refuse('options.allowEmpty', 'expected a boolean');
  const fields = record(snapshot(source, 'source'),
    ['id', 'blocks', 'items', 'wideCols', 'compactCols', 'rowToken', 'gapToken', 'bgWidth', 'variant'], 'source');
  const variant = sectionVariant(fields);
  const { id, blocks, items, wideCols = COLS.wide, compactCols = COLS.compact,
    rowToken = 'token:row.m', gapToken = 'token:gap.m' } = fields;
  if (!idFits(id)) refuse('source.id', 'expected a safe section id');
  if (wideCols !== COLS.wide) refuse('source.wideCols', `expected ${COLS.wide} columns`);
  if (compactCols !== COLS.compact) refuse('source.compactCols', `expected ${COLS.compact} columns`);
  if (typeof rowToken !== 'string' || typeof gapToken !== 'string')
    refuse('source', 'rowToken and gapToken must be token names');
  const list = blocks === undefined ? items : blocks;
  if ((blocks !== undefined && items !== undefined) || !Array.isArray(list))
    refuse('source', 'expected one blocks or items list');
  if (!list.length && !allowEmpty) refuse('source', 'expected one nonempty blocks or items list');
  const name = blocks === undefined ? 'items' : 'blocks';
  const placed = list.map((entry, index) => readItem(entry, `source.${name}.${index}`));
  const ids = new Set(placed.map(({ block }) => block.id));
  if (ids.size !== placed.length) refuse(`source.${name}`, 'block ids must be unique');

  if (!preserveOrder) placed.sort(byWidePosition);
  const wide = fitPlaces(placed.map(({ block, wide }) => [block.id, wide]));
  if (!preserveOrder) placed.sort(byWidePosition);
  /** @type {Section} */
  const section = { id, type: 'section', blocks: placed.map(({ block }) => block), layout: {
    mode: 'place', grid: { row: rowToken, gap: gapToken }, relations: [],
    frames: { wide: { cols: COLS.wide, ref: true, places: wide },
      compact: { cols: COLS.compact, places: compactPlaces(placed) } },
  } };
  if (variant !== undefined) section.variant = variant;
  const findings = audit(section, allowEmpty);
  if (findings.length) throw new OpRefused('fluid-import', findings[0].message, findings);
  return section;
}

/** @param {any} section @returns {Finding[]} */
function audit(section, allowEmpty = false) {
  const blocks = section?.blocks;
  if (!Array.isArray(blocks) || (!allowEmpty && !blocks.length) || blocks.some((block) => !idFits(block?.id)))
    return [{ code: 'blocks', path: 'blocks', message: 'expected a nonempty list of blocks with safe ids' }];
  const findings = validateSection(section);
  // A clean seam pass also establishes dense areas and focal points on the plain data snapshot.
  if (findings.length) return findings;
  const ids = new Set(blocks.map(({ id }) => id));
  if (ids.size !== blocks.length) findings.push({ code: 'block-id', path: 'blocks', message: 'block ids are unique' });
  for (const [name, cols] of Object.entries(COLS)) {
    const frame = section.layout.frames[name];
    const path = `layout.frames.${name}`;
    if (frame?.cols !== cols)
      findings.push({ code: 'cols', path: `${path}.cols`, message: `expected ${cols} columns` });
    const places = frame?.places ?? {};
    /** @type {Placement[]} */
    const occupied = [];
    for (const id of ids) {
      const at = `${path}.places.${id}`;
      if (!Object.hasOwn(places, id)) {
        findings.push({ code: 'place-missing', path: at, message: 'expected a pinned place for each block' });
        continue;
      }
      const place = places[id];
      if (!place.area.every(gridLine))
        findings.push({ code: 'area', path: `${at}.area`, message: 'expected safe grid lines' });
      const collision = occupied.find(([, other]) => overlaps(place.area, other.area));
      if (collision) findings.push({ code: 'overlap', path: `${at}.area`, message: `overlaps ${collision[0]}` });
      occupied.push([id, place]);
    }
  }
  return findings;
}

/** Check both pinned grids, including seam validity, focal bounds and overlap. @param {unknown} section */
export function auditFluidImport(section, options = {}) {
  /** @type {Finding[]} */
  let findings;
  try {
    const { allowEmpty = false } = record(snapshot(options, 'options'), ['allowEmpty'], 'options');
    if (typeof allowEmpty !== 'boolean') refuse('options.allowEmpty', 'expected a boolean');
    findings = audit(snapshot(section, 'section'), allowEmpty);
  } catch (error) {
    findings = error instanceof OpRefused ? error.findings
      : [{ code: 'section', path: '', message: 'expected a valid placement section' }];
  }
  return { ok: findings.length === 0, findings };
}
