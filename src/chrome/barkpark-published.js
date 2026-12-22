// Whether what Barkpark would publish, or has published, is what the author sees. Every key counts, known here or not.
import { readPageShape } from '../core/page-shape.js';

/** A page as Barkpark stores it. @typedef {{ title: string | null, content: Record<string, unknown> }} Version */

const own = (/** @type {any} */ value, /** @type {string} */ key) => Object.hasOwn(value, key);
/** @param {any} value @returns {value is Record<string, any>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value @returns {value is string} */
export const isText = (value) => typeof value === 'string' && value !== '';
/** Barkpark's own keys on a stored document. They aren't part of what is published. */
const RESERVED = new Set(['_id', '_type', '_rev', '_draft', '_publishedId', '_originalId', '_createdAt', '_updatedAt',
  '_fieldRevs', 'field_revs']);
/** Barkpark's mark on a reference that waits for its page to be published. A publish may take it off. */
const WAITING = '_strengthenOnPublish';

/** Whether `stored` is what is `seen` here. A read adds `_type` to an item that has none, and a publish takes the mark
 * off a waiting reference. Everything else counts, also the difference between null and nothing.
 * @param {any} seen @param {any} stored @returns {boolean} */
export function samePublished(seen, stored) {
  if (Array.isArray(seen)) {
    return Array.isArray(stored) && seen.length === stored.length
      && seen.every((item, i) => samePublished(item, stored[i]));
  }
  if (!isRecord(seen)) return seen === stored;
  if (!isRecord(stored)) return false;
  const waited = own(seen, WAITING) && !own(stored, WAITING);
  return [...new Set([...Object.keys(seen), ...Object.keys(stored)])].every((key) => {
    if (own(seen, key) && own(stored, key)) return samePublished(seen[key], stored[key]);
    return key === '_type' || (waited && own(seen, key) && (key === WAITING || key === '_weak'));
  });
}

/** Whether a document as it is read is `version`, its title and every other field. @param {Record<string, any>} row
 * @param {Version} version */
export function sameAsStored(row, version) {
  const content = Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'title' && !RESERVED.has(key)));
  return (row.title ?? null) === version.title && samePublished(content, version.content);
}

/** A stored page in the shape that a site gets (PAGE_QUERY), not checked yet. @param {Version} version */
export function pageOf({ content }) {
  const { sections, fields, values } = content;
  const list = sections ?? [];
  const blocks = (/** @type {any} */ section) => Array.isArray(section?.blocks) ? section.blocks : [];
  const readingOrder = Array.isArray(list)
    ? list.flatMap((section) => blocks(section).map((/** @type {any} */ block) => block?.id)) : [];
  return { id: 'page', draft: true, rev: 'r', updatedAt: null, sections: list, fields: fields ?? [],
    ...(values == null ? {} : { values }), readingOrder };
}
/** The parts of a stored page that the editor holds, read as it reads a page, or null when it can't be read.
 * @param {Version} version */
export function shownOf(version) {
  const { page } = readPageShape(pageOf(version));
  return page && { sections: page.sections, fields: page.fields, values: page.values ?? {} };
}

/** @param {any} value @returns {value is Version} */
export const isVersion = (value) => isRecord(value) && isRecord(value.content)
  && (value.title === null || typeof value.title === 'string');
/** The parts of a review that count, or null when it can't be read or is about another page.
 * @param {any} data @param {string} id */
export function reviewIn(data, id) {
  if (!isRecord(data) || data.id !== id || data.type !== 'page' || (data.publicId ?? id) !== id) return null;
  const { before, result, review: code, draftRevision, publishedRevision = null } = data;
  const now = before === null ? publishedRevision === null : isVersion(before) && isText(publishedRevision);
  return now && isVersion(result) && isText(code) && isText(draftRevision)
    ? { before, result, code, draftRevision, publishedRevision } : null;
}
