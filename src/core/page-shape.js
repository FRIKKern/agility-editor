// The page shape a site reads from Barkpark with GROQ (docs/PAGE-SHAPE.md). PAGE_QUERY makes it from a stored `page`
// document; pageShapeFindings says how a value breaks it. Pure: no evaluator here, any GROQ engine answers the query.
import { fieldsError } from '../model/doc-fields.js';
import { copyData } from '../model/intent.js';
import { migrateSection, StoredSectionError } from '../model/migrate-section.js';
import { readingOrder } from '../model/place.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/**
 * One page, as PAGE_QUERY returns it. `sections` are seam 1 sections exactly as stored: a derived frame comes back
 * without places (renderers derive them, nothing derived is stored) and focal points stay on their frame's places.
 * A section may be stored in either spelling model/migrate-section.js reads; readPageShape gives it as seam 1 v1.
 * @typedef {{ id: string, draft: boolean, rev: string, updatedAt: string | null, sections: Section[],
 *   fields: DocField[], readingOrder: string[] }} PageShape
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
  "readingOrder": coalesce(sections[].blocks[].id, [])
}`;

/** The keys of a page shape, in the query's order. Version 1: a later version only adds keys. */
export const PAGE_KEYS = Object.freeze(['id', 'draft', 'rev', 'updatedAt', 'sections', 'fields', 'readingOrder']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasText = (v) => typeof v === 'string' && v.trim().length > 0;
// ISO 8601 with a date, a time to the second, an optional fraction and a zone: Z or an offset.
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/;

/** A real instant in TIMESTAMP's form: no 30 February, no hour 24, no offset past 23:59. @param {unknown} value */
function isTimestamp(value) {
  const m = typeof value === 'string' ? TIMESTAMP.exec(value) : null;
  if (!m) return false;
  const [y, mo, d, h, mi, s, oh = 0, om = 0] = m.slice(1).map((n) => (n === undefined ? undefined : Number(n)));
  const day = new Date(0);
  day.setUTCFullYear(y, mo - 1, d);
  return day.getUTCFullYear() === y && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d && h < 24 && mi < 60
    && s < 60 && oh < 24 && om < 60 && Number.isFinite(Date.parse(m[0]));
}

/** Why a section's block list cannot be read in order, before the layout is read through it. @returns {Finding[]} */
function blockFindings(blocks, at) {
  if (!Array.isArray(blocks)) return [{ code: 'blocks', path: `${at}.blocks`, message: 'blocks is a list' }];
  /** @type {Finding[]} */
  const out = [];
  const ids = new Set();
  blocks.forEach((block, i) => {
    const path = `${at}.blocks.${i}`;
    if (!isObject(block)) return out.push({ code: 'block', path, message: 'a block is an object' });
    if (!hasText(block.type)) out.push({ code: 'block-type', path: `${path}.type`, message: 'a block has a type' });
    if (!hasText(block.id) || ids.has(block.id))
      out.push({ code: 'block-id', path: `${path}.id`, message: 'each block in a section has its own id' });
    else ids.add(block.id);
  });
  return out;
}

// Our own refusals, known by identity: `instanceof` would run a trap of whatever the caller's proxy throws.
const NOT_DATA = new WeakSet();
class NotData extends Error {
  /** @param {string} path @param {string} message */
  constructor(path, message) {
    super(message);
    this.finding = { code: 'data', path: path.replace(/^\./, ''), message: `${message}: a page is JSON data` };
    NOT_DATA.add(this);
  }
}
const notData = (/** @type {string} */ path, /** @type {string} */ message) => {
  throw new NotData(path, message);
};

/**
 * Every way `page` breaks the page shape, in a stable order; an empty list means it holds. Null is not a page: the
 * caller decides what a missing page means (a 404 on a site). Takes any value and never throws: a value that is not
 * plain JSON data (a list with holes, a getter, a class instance, undefined, a cycle) is one `data` finding at its
 * path, read no further, and the shape is checked on a copy, so no getter or trap of the caller's ever runs.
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
  let data;
  try { data = copyData(page, '', notData); } catch (error) {
    const message = 'a page is JSON data';
    return { page: null, findings: [NOT_DATA.has(error) ? error.finding : { code: 'data', path: '', message }] };
  }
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
 * @param {unknown} page plain JSON data, as copyData makes it @returns {Finding[]} */
function shapeFindings(page) {
  /** @type {Finding[]} */
  const out = [];
  const add = (code, path, message) => out.push({ code, path, message });
  if (!isObject(page)) return add('page', '', 'a page is an object'), out;
  const p = /** @type {Record<string, unknown>} */ (page);
  for (const key of PAGE_KEYS) if (!Object.hasOwn(p, key)) add('page-key', key, `${key} is there`);
  if (out.length) return out;
  if (!hasText(p.id)) add('id', 'id', 'id is a nonempty string');
  if (typeof p.draft !== 'boolean') add('draft', 'draft', 'draft is true or false');
  if (!hasText(p.rev)) add('rev', 'rev', 'rev is a nonempty string');
  if (p.updatedAt !== null && !isTimestamp(p.updatedAt))
    add('updatedAt', 'updatedAt', 'updatedAt is an ISO 8601 timestamp with a zone, or null');
  const fieldsWrong = fieldsError(p.fields);
  if (fieldsWrong) add('fields', 'fields', fieldsWrong);
  if (!Array.isArray(p.sections)) return add('sections', 'sections', 'sections is a list'), out;
  const ids = new Set();
  let readable = true;
  p.sections.forEach((section, i) => {
    const at = `sections.${i}`;
    if (!isObject(section)) return readable = false, add('section', at, 'a section is an object');
    // The section is read by its block ids first, so a block list that cannot be read is named here instead.
    const blocks = blockFindings(section.blocks, at);
    if (blocks.length) readable = false;
    out.push(...blocks);
    if (!blocks.length) {
      try { p.sections[i] = migrateSection(section).section; } catch (error) {
        if (!(error instanceof StoredSectionError)) throw error;
        for (const f of error.findings) add(f.code, f.path ? `${at}.${f.path}` : at, f.message);
      }
    }
    if (!hasText(section.id) || ids.has(section.id)) add('section-id', `${at}.id`, 'each section has its own id');
    else ids.add(section.id);
  });
  if (!readable) return out;
  const order = p.sections.flatMap((section) => readingOrder(section));
  const said = p.readingOrder;
  if (!Array.isArray(said) || said.length !== order.length || order.some((id, i) => said[i] !== id))
    add('readingOrder', 'readingOrder', 'readingOrder is every block id in section and block order');
  return out;
}

/**
 * The one section, read as seam 1 v1, and its fields a single-section reader renders, from a PAGE_QUERY result.
 * Throws with the first finding when the result is no page or breaks the shape, so nothing half-read is rendered.
 * @param {unknown} page @returns {{ section: Section, fields: DocField[], rev: string }}
 */
export function pageSection(page) {
  if (page === null) throw new RangeError('No page has that id in this perspective.');
  const { page: read, findings: [finding] } = readPageShape(page);
  if (!read) throw new TypeError(`The page breaks its shape at ${finding.path || 'the top'}: ${finding.message}.`);
  const { sections, fields, rev } = read;
  if (sections.length !== 1) throw new RangeError(`A reader page renders one section, not ${sections.length}.`);
  return { section: sections[0], fields, rev };
}
