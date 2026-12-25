// The page shape a site reads from Barkpark with GROQ (docs/PAGE-SHAPE.md). PAGE_QUERY makes it from a stored `page`
// document; pageShapeFindings says how a value breaks it. Pure: no evaluator here, any GROQ engine answers the query.
import { fieldsError } from '../model/doc-fields.js';
import { migrateSection, StoredSectionError } from '../model/migrate-section.js';
import { readingOrder } from '../model/place.js';
import { put, readPage } from './page-shape-read.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/**
 * One page, as PAGE_QUERY returns it. `sections` are seam 1 sections exactly as stored: a derived frame comes back
 * without places (renderers derive them, nothing derived is stored) and focal points stay on their frame's places.
 * A section may be stored in either spelling model/migrate-section.js reads; readPageShape gives it as seam 1 v1.
 * @typedef {{ id: string, draft: boolean, rev: string, updatedAt: string | null, sections: Section[],
 *   fields: DocField[], values?: Record<string, unknown>, readingOrder: string[] }} PageShape
 */

/** One page by `$id`. Under Barkpark's `published` perspective (its default) a draft never matches, so the result is
 * null until the page is published; `drafts` lays the draft over it, and `raw` matches `drafts.<id>` itself. */
export const PAGE_QUERY = `*[_type == "page" && _id == $id][0]{
  "id": _id,
  "draft": coalesce(_originalId, _id) in path("drafts.**"),
  "rev": _rev,
  "updatedAt": _updatedAt,
  "sections": coalesce(sections, []),
  "fields": coalesce(fields, []),
  defined(values) => { "values": values },
  "readingOrder": coalesce(sections[].blocks[].id, [])
}`;

/** The keys of a page shape, in the query's order. Version 1: a later version only adds keys. */
export const PAGE_KEYS = Object.freeze(['id', 'draft', 'rev', 'updatedAt', 'sections', 'fields', 'readingOrder']);
const KEYS = ['id', 'draft', 'rev', 'updatedAt', 'sections', 'fields', 'readingOrder'];

// Built-ins are taken at load, as page code may replace them or a prototype's member later. Loops are indexed and
// lists are defined into, never pushed or spread, so no planted iterator or setter decides a finding.
const apply = Reflect.apply, construct = Reflect.construct, hasOwn = Object.hasOwn, isArray = Array.isArray;
const SavedDate = Date, SavedNumber = Number, SavedSet = Set, parseDate = Date.parse, isFinite = Number.isFinite;
const exec = RegExp.prototype.exec, trim = String.prototype.trim, setHas = Set.prototype.has;
const setAdd = Set.prototype.add, setYear = Date.prototype.setUTCFullYear, getYear = Date.prototype.getUTCFullYear;
const getMonth = Date.prototype.getUTCMonth, getDate = Date.prototype.getUTCDate;
const SavedRangeError = RangeError, SavedTypeError = TypeError;

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => v !== null && typeof v === 'object' && !apply(isArray, undefined, [v]);
const hasText = (v) => typeof v === 'string' && apply(trim, v, []).length > 0;
/** @param {unknown} v @returns {v is unknown[]} */
const isList = (v) => apply(isArray, undefined, [v]);
/** @param {unknown[]} list @param {unknown} value */
const append = (list, value) => put(list, list.length, value);
const owns = (/** @type {object} */ v, /** @type {string} */ key) => apply(hasOwn, undefined, [v, key]);
// ISO 8601 with a date, a time to the second, an optional fraction and a zone: Z or an offset.
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/;

/** A real instant in TIMESTAMP's form: no 30 February, no hour 24, no offset past 23:59. @param {unknown} value */
function isTimestamp(value) {
  const m = typeof value === 'string' ? apply(exec, TIMESTAMP, [value]) : null;
  if (!m) return false;
  const n = (/** @type {number} */ i) => m[i] === undefined ? 0 : apply(SavedNumber, undefined, [m[i]]);
  const y = n(1), mo = n(2), d = n(3), h = n(4), mi = n(5), s = n(6), oh = n(7), om = n(8);
  const day = construct(SavedDate, [0]);
  apply(setYear, day, [y, mo - 1, d]);
  return apply(getYear, day, []) === y && apply(getMonth, day, []) === mo - 1 && apply(getDate, day, []) === d
    && h < 24 && mi < 60 && s < 60 && oh < 24 && om < 60
    && apply(isFinite, undefined, [apply(parseDate, SavedDate, [m[0]])]);
}

/** Why a section's block list cannot be read in order, before the layout is read through it. @returns {Finding[]} */
function blockFindings(blocks, at) {
  if (!isList(blocks)) return [{ code: 'blocks', path: `${at}.blocks`, message: 'blocks is a list' }];
  /** @type {Finding[]} */
  const out = [];
  const ids = construct(SavedSet, []);
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i], path = `${at}.blocks.${i}`;
    if (!isObject(block)) {
      append(out, { code: 'block', path, message: 'a block is an object' });
      continue;
    }
    if (!hasText(block.type)) append(out, { code: 'block-type', path: `${path}.type`, message: 'a block has a type' });
    if (!hasText(block.id) || apply(setHas, ids, [block.id]))
      append(out, { code: 'block-id', path: `${path}.id`, message: 'each block in a section has its own id' });
    else apply(setAdd, ids, [block.id]);
  }
  return out;
}

/**
 * Every way `page` breaks the page shape, in a stable order; an empty list means it holds. Null is not a page: the
 * caller decides what a missing page means (a 404 on a site). Takes any value and never throws: a value that is not
 * plain JSON data (a list with holes, a getter, a class instance, undefined, a cycle) is one `data` finding at its
 * path, read no further. Each of the caller's objects is read once (page-shape-read.js), a page over its step budget
 * or depth cap is one `data` finding too, and the shape is checked on that copy, so no getter of the caller's runs.
 * @param {unknown} page @returns {Finding[]}
 */
export const pageShapeFindings = (page) => readPageShape(page).findings;

/**
 * `page` read as the page shape: `page` is a copy of it with each section read as seam 1 v1 (Barkpark's stored
 * spelling, bare grid tokens and a left-out empty relation list, migrated by model/migrate-section.js), or null
 * with the findings pageShapeFindings names. A section v1 cannot read (a token it does not draw, a prototype key, a
 * block list it cannot read) is a finding, never guessed at. Never throws, and no getter of the caller's runs.
 * @param {unknown} page @returns {{ page: PageShape, findings: [] } | { page: null, findings: Finding[] }}
 */
export function readPageShape(page) {
  if (page === null || typeof page !== 'object')
    return { page: null, findings: [{ code: 'page', path: '', message: 'a page is an object' }] };
  // One read of each of the caller's objects, into a copy that shares nothing with the caller or itself.
  let read;
  try { read = readPage(page); } catch {
    return { page: null, findings: [{ code: 'data', path: '', message: 'a page is JSON data' }] };
  }
  if (read.finding) return { page: null, findings: [read.finding] };
  const data = read.value;
  try {
    const findings = shapeFindings(data);
    return findings.length ? { page: null, findings } : { page: /** @type {PageShape} */ (data), findings: [] };
  } catch {
    // The checks read only plain data, so this is a bug of ours: still a finding, never a throw at the caller.
    const message = 'the page could not be checked as a page shape';
    return { page: null, findings: [{ code: 'unreadable', path: '', message }] };
  }
}

/** The findings; each readable section of `page` is replaced by its seam 1 v1 reading.
 * @param {unknown} page plain JSON data, as readPage makes it @returns {Finding[]} */
function shapeFindings(page) {
  /** @type {Finding[]} */
  const out = [];
  const add = (code, path, message) => append(out, { code, path, message });
  if (!isObject(page)) return add('page', '', 'a page is an object'), out;
  const p = /** @type {Record<string, unknown>} */ (page);
  for (let i = 0; i < KEYS.length; i++) if (!owns(p, KEYS[i])) add('page-key', KEYS[i], `${KEYS[i]} is there`);
  if (out.length) return out;
  if (!hasText(p.id)) add('id', 'id', 'id is a nonempty string');
  if (typeof p.draft !== 'boolean') add('draft', 'draft', 'draft is true or false');
  if (!hasText(p.rev)) add('rev', 'rev', 'rev is a nonempty string');
  if (p.updatedAt !== null && !isTimestamp(p.updatedAt))
    add('updatedAt', 'updatedAt', 'updatedAt is an ISO 8601 timestamp with a zone, or null');
  if (owns(p, 'values') && !isObject(p.values)) add('values', 'values', 'values is a field map');
  const fieldsWrong = fieldsError(p.fields);
  if (fieldsWrong) add('fields', 'fields', fieldsWrong);
  const sections = p.sections;
  if (!isList(sections)) return add('sections', 'sections', 'sections is a list'), out;
  const ids = construct(SavedSet, []);
  let readable = true;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i], at = `sections.${i}`;
    if (!isObject(section)) {
      readable = false;
      add('section', at, 'a section is an object');
      continue;
    }
    // The section is read by its block ids first, so a block list that cannot be read is named here instead.
    const blocks = blockFindings(section.blocks, at);
    if (blocks.length) readable = false;
    for (let j = 0; j < blocks.length; j++) append(out, blocks[j]);
    if (!blocks.length) {
      try { put(sections, i, migrateSection(section).section); } catch (error) {
        if (!(error instanceof StoredSectionError)) throw error;
        const found = error.findings;
        for (let j = 0; j < found.length; j++) {
          const f = found[j];
          add(f.code, f.path ? `${at}.${f.path}` : at, f.message);
        }
      }
    }
    if (!hasText(section.id) || apply(setHas, ids, [section.id]))
      add('section-id', `${at}.id`, 'each section has its own id');
    else apply(setAdd, ids, [section.id]);
  }
  if (!readable) return out;
  /** @type {unknown[]} */ const order = [];
  for (let i = 0; i < sections.length; i++) {
    const inner = readingOrder(sections[i]);
    for (let j = 0; j < inner.length; j++) append(order, inner[j]);
  }
  const said = p.readingOrder;
  let same = isList(said) && said.length === order.length;
  for (let i = 0; same && i < order.length; i++) same = said[i] === order[i];
  if (!same) add('readingOrder', 'readingOrder', 'readingOrder is every block id in section and block order');
  return out;
}

/**
 * The one section, read as seam 1 v1, and its fields a single-section reader renders, from a PAGE_QUERY result.
 * Throws with the first finding when the result is no page or breaks the shape, so nothing half-read is rendered.
 * @param {unknown} page
 * @returns {{ section: Section, fields: DocField[], rev: string, values?: Record<string, unknown> }}
 */
export function pageSection(page) {
  if (page === null) throw construct(SavedRangeError, ['No page has that id in this perspective.']);
  const result = readPageShape(page), read = result.page, finding = result.findings[0];
  if (!read) {
    throw construct(SavedTypeError,
      [`The page breaks its shape at ${finding.path || 'the top'}: ${finding.message}.`]);
  }
  const sections = read.sections, fields = read.fields, rev = read.rev;
  if (sections.length !== 1)
    throw construct(SavedRangeError, [`A reader page renders one section, not ${sections.length}.`]);
  return { section: sections[0], fields, rev, ...(owns(read, 'values') && { values: read.values }) };
}

/** One line naming why a page (or a site) was not drawn, for the error a framework raises at build or request time.
 * @param {{ status: number, findings: Finding[] }} result @param {'page' | 'site'} [what] */
export function refusalMessage({ status, findings }, what = 'page') {
  const said = findings.map(({ path, message }) => `${path || 'the top'}: ${message.replace(/\.$/, '')}`)
    .join('; ');
  return `Agility ${what} not drawn (${status})${said ? `: ${said}` : ''}.`;
}
