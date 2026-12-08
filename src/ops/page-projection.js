import { copyData, isDataRecord } from '../model/intent.js';
import { isPinned, readingOrder, validateSection } from '../model/place.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ includeDrafts?: boolean }} DraftOptions */
/** @typedef {DraftOptions & { globalHeader?: Section | null, globalFooter?: Section | null }} PageOptions */
/** @typedef {{ cols: number, ref: boolean, pinned: boolean }} FrameSummary */
/** @typedef {{ wide: FrameSummary | null, compact: FrameSummary | null }} SectionFrames */
/**
 * Published page data with a string slug and plain SEO fields. The two summaries are keyed by the ids of
 * `sections`, in which blocks stay in Seam 1 reading order. Each absent frame has a null summary. Global
 * sections are supplied separately from the body and are null when absent.
 * @typedef {{ _id: string, slug: string, title: string, seo: Data, sections: Section[],
 *   readingOrder: Record<string, string[]>, frames: Record<string, SectionFrames>,
 *   globalHeader: Section | null, globalFooter: Section | null }} ProjectedPage
 */

/** Read one published page by its `$slug`. Pass the result to projectPage to validate it and add the summaries. */
export const PAGE_GROQ_QUERY = `*[_type == "page" && slug.current == $slug && !(_id in path("drafts.**"))][0]{
  _id,
  "slug": slug.current,
  title,
  seo,
  sections,
  globalHeader,
  globalFooter
}`;

const FRAME_NAMES = /** @type {const} */ (['wide', 'compact']);
const GLOBAL_SECTIONS = /** @type {const} */ (['globalHeader', 'globalFooter']);
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const isDraft = (value) => typeof value === 'string' && value.startsWith('drafts.');
const draftsAllowed = (options) => Object.getOwnPropertyDescriptor(options ?? {}, 'includeDrafts')?.value === true;

class PageDataError extends TypeError {
  /** @param {string} path @param {string} message */
  constructor(path, message) {
    super(`${path || 'page'}: ${message}`);
    this.finding = { code: 'page-data', path, message };
  }
}

/** @param {string} path @param {string} message @returns {never} */
function invalidData(path, message) {
  throw new PageDataError(path.replace(/^\./, ''), message);
}

/** @param {unknown} section @param {string} path @returns {Finding[]} */
function sectionFindings(section, path) {
  if (!isDataRecord(section)) return [{ code: 'section', path, message: 'a section is an object' }];
  if (!Array.isArray(section.blocks))
    return [{ code: 'blocks', path: `${path}.blocks`, message: 'blocks is a list' }];

  /** @type {Finding[]} */
  const out = [];
  const ids = new Set();
  for (const [index, block] of section.blocks.entries()) {
    const at = `${path}.blocks.${index}`;
    if (!isDataRecord(block) || !hasText(block.id) || ids.has(block.id)) {
      out.push({ code: 'block-id', path: `${at}.id`, message: 'each block needs a unique, nonempty id' });
    } else {
      ids.add(block.id);
      if (!hasText(block.type)) out.push({ code: 'block-type', path: `${at}.type`, message: 'a block needs a type' });
    }
  }
  if (out.length) return out;

  try {
    return validateSection(section).map((issue) => ({ ...issue, path: `${path}.${issue.path}` }));
  } catch {
    return [{ code: 'layout', path: `${path}.layout`, message: 'malformed place layout' }];
  }
}

/** @param {Data} page @param {boolean} includeDrafts @returns {Finding[]} */
function pageFindings(page, includeDrafts) {
  const out = [];
  const add = (code, path, message) => out.push({ code, path, message });
  if (!hasText(page._id)) add('page-id', '_id', 'a page needs a nonempty id');
  else if (!includeDrafts && isDraft(page._id)) add('draft-page', '_id', 'a published page cannot have a draft id');
  if (!hasText(page.slug)) add('slug', 'slug', 'a page needs a nonempty slug');
  if (!hasText(page.title)) add('title', 'title', 'a page needs a nonempty title');
  if (!isDataRecord(page.seo)) add('seo', 'seo', 'seo is an object');

  if (!Array.isArray(page.sections)) add('sections', 'sections', 'sections is a list');
  else {
    const ids = new Set();
    for (const [index, section] of page.sections.entries()) {
      const at = `sections.${index}`;
      out.push(...sectionFindings(section, at));
      if (!hasText(section?.id) || ids.has(section.id)) {
        add('section-id', `${at}.id`, 'each page section needs a unique, nonempty id');
      } else ids.add(section.id);
    }
  }
  for (const key of GLOBAL_SECTIONS) {
    if (page[key] === null) continue;
    out.push(...sectionFindings(page[key], key));
    if (isDataRecord(page[key]) && !hasText(page[key].id)) add('section-id', `${key}.id`, 'a section needs an id');
  }
  return out;
}

/** @param {Frame | undefined} frame @returns {FrameSummary | null} */
function summarizeFrame(frame) {
  return frame ? { cols: frame.cols, ref: frame.ref === true, pinned: isPinned(frame) } : null;
}

/** @template T @param {T} data @returns {T} */
function freezeData(data) {
  if (data !== null && typeof data === 'object') {
    for (const value of Object.values(data)) freezeData(value);
    Object.freeze(data);
  }
  return data;
}

/**
 * Make a frozen page from a stored record or a PAGE_GROQ_QUERY result. A stored slug object becomes its
 * `current` string. Missing SEO becomes an empty record. Global section options override embedded values,
 * including when explicitly set to null. Draft ids are allowed only for an explicit preview.
 * @param {unknown} page @param {PageOptions} [options] @returns {ProjectedPage}
 */
export function projectPage(page, options = {}) {
  if (!isDataRecord(page)) invalidData('', 'expected a stored page object');
  const includeDrafts = draftsAllowed(options);
  if (isDraft(Object.getOwnPropertyDescriptor(page, '_id')?.value) && !includeDrafts)
    throw new RangeError('Refusing draft publication projection');

  const stored = copyData(page, 'page', invalidData);
  const { _id, slug, title, seo, sections } = stored;
  const { globalHeader = stored.globalHeader ?? null, globalFooter = stored.globalFooter ?? null } = options;
  const fields = {
    _id, slug: isDataRecord(slug) ? slug.current : slug, title, seo: seo ?? {}, sections,
    globalHeader: copyData(globalHeader, 'globalHeader', invalidData),
    globalFooter: copyData(globalFooter, 'globalFooter', invalidData),
  };
  const [issue] = pageFindings(fields, includeDrafts);
  if (issue) throw new TypeError(`Invalid page at ${issue.path}: ${issue.message}`);

  return freezeData({
    ...fields,
    readingOrder: Object.fromEntries(sections.map((section) => [section.id, readingOrder(section)])),
    frames: Object.fromEntries(sections.map(({ id, layout: { frames } }) => [id, {
      wide: summarizeFrame(frames.wide), compact: summarizeFrame(frames.compact),
    }])),
  });
}

/** @param {unknown} value @param {FrameSummary | null} expected */
function matchesFrame(value, expected) {
  if (expected === null) return value === null;
  return isDataRecord(value) && Object.keys(value).length === 3 && value.cols === expected.cols
    && value.ref === expected.ref && value.pinned === expected.pinned;
}

/** @param {ProjectedPage} page @returns {Finding[]} */
function summaryFindings({ sections, readingOrder: order, frames }) {
  /** @type {Finding[]} */
  const out = [];
  const checkKeys = (record, key) => {
    if (isDataRecord(record) && Object.keys(record).length === sections.length
      && sections.every(({ id }) => Object.hasOwn(record, id))) return true;
    out.push({ code: key, path: key, message: `${key} is keyed by the page section ids` });
    return false;
  };
  const hasOrder = checkKeys(order, 'readingOrder');
  const hasFrames = checkKeys(frames, 'frames');
  for (const section of sections) {
    const id = section.id;
    if (hasOrder) {
      const actual = order[id], expected = readingOrder(section);
      if (!Array.isArray(actual) || actual.length !== expected.length
        || expected.some((block, i) => block !== actual[i])) {
        out.push({ code: 'readingOrder', path: `readingOrder.${id}`, message: 'reading order matches block order' });
      }
    }
    if (hasFrames) {
      const entry = frames[id];
      if (!isDataRecord(entry) || Object.keys(entry).length !== FRAME_NAMES.length) {
        out.push({ code: 'frames', path: `frames.${id}`, message: 'expected wide and compact frame summaries' });
        continue;
      }
      for (const name of FRAME_NAMES) {
        if (!matchesFrame(entry[name], summarizeFrame(section.layout.frames[name]))) {
          out.push({ code: 'frame', path: `frames.${id}.${name}`, message: 'summary must match the section layout' });
        }
      }
    }
  }
  return out;
}

/** Check a projected page, including the summaries. Pass includeDrafts: true only when checking a preview.
 * @param {unknown} shape @param {DraftOptions} [options] @returns {Finding[]}
 */
export function validateProjectedPage(shape, options = {}) {
  try {
    const page = copyData(shape, '', invalidData);
    if (!isDataRecord(page)) return [{ code: 'page', path: '', message: 'expected a projected page object' }];
    const out = pageFindings(page, draftsAllowed(options));
    return out.length ? out : summaryFindings(/** @type {ProjectedPage} */ (page));
  } catch (error) {
    if (!(error instanceof PageDataError)) throw error;
    return [error.finding];
  }
}
