// M2 Hands: import a plain Fluid grid descriptor into the editor's pinned placement frames.
// Each public call reads its arguments once, as own data, through one reader of its own (import-fe-read.js), then
// works on those copies alone: lists are walked by index, fields are read only when own, results are defined, and
// every String, RegExp, Array and Object member used was taken at load, so no page-replaced built-in, prototype
// getter or setter decides an import or an audit.
import { acceptsFieldValue } from '../model/binding.js';
import { isSectionVariant } from '../model/place.js';
import { audit, COLS, gridLine, idFits } from './import-fe-audit.js';
import { byWidePosition, compactPlaces, fail, fitPlaces } from './import-fe-fit.js';
import { append, cut, isList, isRecord, keysOf, matches, own, owns, put, record as bare, refusal, refusalFindings,
  sortedBy } from './import-fe-own.js';
import { reader } from './import-fe-read.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./import-fe-fit.js').Item} Item */
/** @typedef {import('./import-fe-fit.js').Placement} Placement */

const CONTENT = ['label', 'heading', 'text', 'src', 'alt', 'caption', 'href'];
const LINES = ['rowStart', 'colStart', 'rowEnd', 'colEnd'];
const PLACE_KEYS = ['rowStart', 'colStart', 'rowEnd', 'colEnd', 'z', 'focal'];
const ITEM_KEYS = ['id', 'type', 'wide', 'compact', 'label', 'heading', 'text', 'src', 'alt', 'caption', 'href'];
const SOURCE_KEYS = ['id', 'blocks', 'items', 'wideCols', 'compactCols', 'rowToken', 'gapToken', 'bgWidth', 'variant'];
const UNSAFE = /[\s\\<>"'\p{Cc}\p{Cf}]/u, RELATIVE = /^[^/:?#]+(?:[/?#]|$)/, CONTACT = /^(?:mailto|tel):/i;
const TYPE = /^[a-z][a-z0-9-]*$/;

/** Whether `list` holds `key`. @param {readonly unknown[]} list @param {unknown} key */
function includes(list, key) {
  for (let i = 0; i < list.length; i++) if (list[i] === key) return true;
  return false;
}

/** `value` when it is a record whose every own key is one of `keys`. @param {unknown} value
 * @param {readonly string[]} keys @param {string} path @returns {Record<string, unknown>} */
function record(value, keys, path) {
  const names = isRecord(value) ? keysOf(value) : null;
  let fits = names !== null;
  for (let i = 0; fits && i < names.length; i++) if (!includes(keys, names[i])) fits = false;
  if (!fits) fail(path, 'expected a plain record with supported fields');
  return /** @type {Record<string, unknown>} */ (value);
}

/** @param {string} value @param {string} field */
function safeTarget(value, field) {
  if (matches(UNSAFE, value) || cut(value, 0, 2) === '//') return false;
  if (matches(RELATIVE, value)) return true;
  return acceptsFieldValue('url', value) && (field === 'href' || !matches(CONTACT, value));
}

/** @param {unknown} point */
const unit = (point) => typeof point === 'number' && point >= 0 && point <= 1;

/** @param {unknown} value @param {number} cols @param {string} path @returns {Place} */
function readPlace(value, cols, path) {
  const fields = record(value, PLACE_KEYS, path);
  const area = /** @type {Place['area']} */ (/** @type {unknown} */ ([]));
  let lines = true;
  for (let i = 0; i < LINES.length; i++) {
    const line = own(fields, LINES[i]);
    if (!gridLine(line)) lines = false;
    put(area, i, line);
  }
  if (!lines || area[0] >= area[2] || area[1] >= area[3] || area[3] > cols + 1)
    fail(path, 'expected an in-bounds area with increasing grid lines');
  const z = own(fields, 'z'), focal = own(fields, 'focal');
  if (focal !== undefined && (!isList(focal) || focal.length !== 2 || !unit(focal[0]) || !unit(focal[1])))
    fail(`${path}.focal`, 'expected two coordinates in 0..1');
  /** @type {Place} */ const place = { area };
  if (z !== undefined) put(place, 'z', z);
  if (focal !== undefined) put(place, 'focal', [focal[0], focal[1]]);
  return place;
}

/** @param {unknown} value @param {string} path @returns {Item} */
function readItem(value, path) {
  const fields = record(value, ITEM_KEYS, path);
  const id = own(fields, 'id'), type = own(fields, 'type');
  if (!idFits(id)) fail(`${path}.id`, 'expected a safe block id');
  if (typeof type !== 'string' || !matches(TYPE, type)) fail(`${path}.type`, 'expected a block type');
  const block = /** @type {Block} */ ({ id, type });
  for (let i = 0; i < CONTENT.length; i++) {
    const field = CONTENT[i];
    if (!owns(fields, field)) continue;
    const content = fields[field];
    if (typeof content !== 'string' || ((field === 'src' || field === 'href') && !safeTarget(content, field)))
      fail(`${path}.${field}`, 'expected safe text');
    put(block, field, content);
  }
  const wide = readPlace(own(fields, 'wide'), COLS.wide, `${path}.wide`);
  const raw = own(fields, 'compact');
  const compact = raw === undefined ? undefined : readPlace(raw, COLS.compact, `${path}.compact`);
  return /** @type {Item} */ ({ __proto__: null, block, wide, compact });
}

/** Fluid's background width is independent of its height settings and placement frames.
 * A normalized descriptor may already name the section variant.
 * @param {Record<string, unknown>} fields @returns {Section['variant']} */
function sectionVariant(fields) {
  const bgWidth = own(fields, 'bgWidth'), variant = own(fields, 'variant');
  if (bgWidth !== undefined) {
    if (variant !== undefined) fail('source', 'supply either bgWidth or variant');
    if (bgWidth === 'full-bleed') return 'wide';
    if (bgWidth === 'inset') return 'inset';
    fail('source.bgWidth', 'expected full-bleed or inset');
  }
  if (variant === undefined) return;
  if (!isSectionVariant(variant)) fail('source.variant', 'expected wide or inset');
  return variant;
}

/** `fields[key]` when own, else `fallback`. @param {Record<string, unknown>} fields @param {string} key
 * @param {unknown} fallback */
const or = (fields, key, fallback) => owns(fields, key) ? fields[key] : fallback;

/** Import a descriptor with one `blocks` or `items` list. Preserve its supplied order when requested.
 * With no compact box, a block stacks after the supplied compact boxes and keeps its wide height and focal point.
 * @param {unknown} source @param {{ preserveOrder?: boolean, allowEmpty?: boolean }} [options] @returns {Section}
 */
export function importFluidSection(source, options = {}) {
  const read = reader();
  const opts = record(read.read(options, 'options'), ['preserveOrder', 'allowEmpty'], 'options');
  const preserveOrder = or(opts, 'preserveOrder', false), allowEmpty = or(opts, 'allowEmpty', false);
  if (typeof preserveOrder !== 'boolean') fail('options.preserveOrder', 'expected a boolean');
  if (typeof allowEmpty !== 'boolean') fail('options.allowEmpty', 'expected a boolean');
  const fields = record(read.read(source, 'source'), SOURCE_KEYS, 'source');
  const variant = sectionVariant(fields);
  const id = own(fields, 'id'), blocks = own(fields, 'blocks'), items = own(fields, 'items');
  const rowToken = or(fields, 'rowToken', 'token:row.m'), gapToken = or(fields, 'gapToken', 'token:gap.m');
  if (!idFits(id)) fail('source.id', 'expected a safe section id');
  if (or(fields, 'wideCols', COLS.wide) !== COLS.wide) fail('source.wideCols', `expected ${COLS.wide} columns`);
  if (or(fields, 'compactCols', COLS.compact) !== COLS.compact)
    fail('source.compactCols', `expected ${COLS.compact} columns`);
  if (typeof rowToken !== 'string' || typeof gapToken !== 'string')
    fail('source', 'rowToken and gapToken must be token names');
  const list = blocks === undefined ? items : blocks;
  if ((blocks !== undefined && items !== undefined) || !isList(list))
    fail('source', 'expected one blocks or items list');
  if (!list.length && !allowEmpty) fail('source', 'expected one nonempty blocks or items list');
  const name = blocks === undefined ? 'items' : 'blocks';
  /** @param {number} count */
  const charge = (count) => read.charge(count, `source.${name}`);
  /** @type {Item[]} */ let placed = [];
  for (let i = 0; i < list.length; i++) append(placed, readItem(list[i], `source.${name}.${i}`));
  const seen = bare();
  for (let i = 0; i < placed.length; i++) {
    if (owns(seen, placed[i].block.id)) fail(`source.${name}`, 'block ids must be unique');
    put(seen, placed[i].block.id, true);
  }
  if (!preserveOrder) placed = sortedBy(placed, byWidePosition, charge);
  /** @type {Placement[]} */ const entries = [];
  for (let i = 0; i < placed.length; i++) append(entries, { __proto__: null, id: placed[i].block.id,
    place: placed[i].wide });
  const wide = fitPlaces(entries, charge);
  if (!preserveOrder) placed = sortedBy(placed, byWidePosition, charge);
  /** @type {Block[]} */ const out = [];
  for (let i = 0; i < placed.length; i++) append(out, placed[i].block);
  /** @type {Section} */
  const section = /** @type {Section} */ (/** @type {unknown} */ ({ id, type: 'section', blocks: out, layout: {
    mode: 'place', grid: { row: rowToken, gap: gapToken }, relations: [],
    frames: { wide: { cols: COLS.wide, ref: true, places: wide },
      compact: { cols: COLS.compact, places: compactPlaces(placed, charge) } },
  } }));
  if (variant !== undefined) put(section, 'variant', variant);
  const findings = audit(section, allowEmpty);
  if (!findings.length) return section;
  // The audit's findings may come from validateSection: only an own first finding with an own message is trusted.
  const first = own(findings, '0'), message = isRecord(first) ? own(first, 'message') : undefined;
  if (typeof message === 'string') throw refusal('fluid-import', message, findings);
  const why = 'expected a valid placement section';
  throw refusal('fluid-import', why, [{ code: 'section', path: '', message: why }]);
}

/** Check both pinned grids, including seam validity, focal bounds and overlap. @param {unknown} section
 * @param {{ allowEmpty?: boolean }} [options] */
export function auditFluidImport(section, options = {}) {
  /** @type {Finding[]} */
  let findings;
  try {
    const read = reader();
    const allowEmpty = or(record(read.read(options, 'options'), ['allowEmpty'], 'options'), 'allowEmpty', false);
    if (typeof allowEmpty !== 'boolean') fail('options.allowEmpty', 'expected a boolean');
    findings = audit(read.read(section, 'section'), allowEmpty);
  } catch (error) {
    findings = /** @type {Finding[] | undefined} */ (refusalFindings(error))
      ?? [{ code: 'section', path: '', message: 'expected a valid placement section' }];
  }
  return { ok: findings.length === 0, findings };
}
