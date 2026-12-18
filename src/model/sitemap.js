// sitemap.xml for a site (src/model/site.js): every published page a search engine may index, at its URL on the
// site's origin, in pathname order, so the same site always writes the same bytes. It reads its own copy of the site
// (readSite), so nothing it is given runs while it writes. Pages, origin, paths and dates are read as own data, once:
// no prototype supplies a page, a field or the origin, and no getter or proxy trap runs.
import { copyData } from './intent.js';
import { readSite } from './site.js';
import { sitePath, siteOrigin } from './site-paths.js';
import { denseLength } from './site-redirects.js';

/** @typedef {import('./site.js').SitePage} SitePage */

export const SITEMAP_TYPE = 'application/xml; charset=utf-8';

const XML_ENTITIES = /** @type {Record<string, string>} */ ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
});

/** @param {string} value */
export const escapeXml = (value) => value.replace(/[&<>"']/g, (character) => XML_ENTITIES[character]);

/** Read when a key is an accessor or a trap throws: unreadable, never the same as a missing key. */
const UNREADABLE = Symbol('unreadable');

/** The own data value at `key`; undefined for a missing key or a value that is not an object; UNREADABLE for an
 * accessor or a trap that throws. @param {unknown} value @param {string} key @returns {unknown} */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (!entry) return undefined;
    return Object.hasOwn(entry, 'value') ? entry.value : UNREADABLE;
  } catch {
    return UNREADABLE;
  }
}

/** @typedef {{ index: number, page: SitePage, path: unknown, lastmod: unknown }} Listed */

// Taken when the module loads, so a later change to Object cannot swap it.
const { defineProperty } = Object;

/** Defined, not pushed, so a setter on Array.prototype never sees an item.
 * @param {unknown[]} list @param {unknown} item */
const append = (list, item) =>
  defineProperty(list, list.length, { value: item, writable: true, enumerable: true, configurable: true });

/** The pages a sitemap lists, each with its index and its own path and lastmod, or null when the site's own `pages`
 * is not a dense list. A page is listed only when it is an object whose own draft and noindex are each missing or
 * not true: an accessor or a trap that throws on either counts as true, so it is never listed.
 * @param {unknown} site @returns {Listed[] | null} */
function listed(site) {
  const pages = own(site, 'pages');
  const length = denseLength(pages);
  if (length < 0) return null;
  // Each page's own fields, read once into a record with no prototype, so the filter below reads only them.
  /** @type {(Listed & { draft: unknown, noindex: unknown })[]} */ const records = [];
  for (let index = 0; index < length; index++) {
    const page = own(pages, String(index));
    if (page === null || typeof page !== 'object') continue;
    const draft = own(page, 'draft'), noindex = own(page, 'noindex');
    append(records, {
      __proto__: null, index, page: /** @type {SitePage} */ (page),
      path: own(page, 'path'), lastmod: own(page, 'lastmod'),
      draft: draft === UNREADABLE || draft, noindex: noindex === UNREADABLE || noindex,
    });
  }
  /** A filter over the records that calls nothing on Array.prototype.
   * @param {(record: typeof records[number]) => boolean} keep */
  const filter = (keep) => {
    /** @type {Listed[]} */ const list = [];
    for (let at = 0; at < records.length; at++) {
      const record = records[at];
      if (!keep(record)) continue;
      append(list, { index: record.index, page: record.page, path: record.path, lastmod: record.lastmod });
    }
    return list;
  };
  return filter(({ draft, noindex }) => draft !== true && noindex !== true);
}

/** The pages a sitemap lists: not drafts and not noindex. A site whose own `pages` is not a dense list lists none.
 * Never throws. @param {unknown} site @returns {SitePage[]} */
export function sitemapPages(site) {
  return (listed(site) ?? []).map(({ page }) => page);
}

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new Error(`${path || 'site'}: ${message}`, { cause: { code, path, message } });
}

// The keys site.js reads by name on a site, a page and a section. readSite's copy keeps Object.prototype, so a key
// the site lacks is looked up there, where an accessor or an object could run code while it reads.
const READ_KEYS = Object.freeze(['type', 'id', 'baseUrl', 'globalSections', 'pages', 'redirects', 'path', 'title',
  'draft', 'noindex', 'lastmod', 'globals', 'sections']);

/** Refuses when Object.prototype holds one of READ_KEYS as an accessor or an object. No getter runs. */
function refuseUnsafePrototype() {
  for (let at = 0; at < READ_KEYS.length; at++) {
    const key = READ_KEYS[at], entry = Object.getOwnPropertyDescriptor(Object.prototype, key);
    const value = entry && Object.hasOwn(entry, 'value') ? entry.value : refuse;
    if (entry && ((typeof value === 'object' && value !== null) || typeof value === 'function')) {
      refuse('site-data', '', `a site is JSON data: Object.prototype holds ${key}`);
    }
  }
}

/** A copy of `site` as JSON data, read once, with readSite's findings for one it cannot copy. Every proxy trap of
 * `site` runs here and none later, so nothing it does can change Object.prototype after the check. A value that is
 * not an object goes to readSite as it is. @param {unknown} site @returns {unknown} */
function snapshot(site) {
  if (site === null || typeof site !== 'object') return site;
  /** @type {{ path: string, message: string } | null} */ let failed = null;
  let plain = false;
  try {
    const proto = Object.getPrototypeOf(site);
    plain = proto === Object.prototype || proto === null;
    if (plain) return copyData(site, '', (path, message) => { throw (failed = { path: path.slice(1), message }); });
  } catch {
    // Read from `failed` alone: destructuring a fallback {} would look path and message up on Object.prototype.
    const path = failed ? failed.path : '', message = failed ? failed.message : 'a site is JSON data';
    refuse('site-data', path, `a site is JSON data: ${message}`);
  }
  return refuse('site', '', 'a site is a plain object');
}

/**
 * The sitemap of a valid site. A site with findings throws with the first as its cause: a host serves no sitemap
 * for a site it cannot read. Neither is a site whose own origin, pages or listed paths only a prototype supplies,
 * nor one read while Object.prototype holds an accessor or an object at a key site.js reads: no getter there runs.
 * @param {unknown} site @returns {string}
 */
export function buildSitemap(site) {
  const copy = snapshot(site);
  refuseUnsafePrototype();
  const { site: valid, findings: [finding] } = readSite(copy);
  if (!valid) throw new Error(`${finding.path || 'site'}: ${finding.message}`, { cause: finding });
  const origin = siteOrigin(own(valid, 'baseUrl'));
  if (!origin) refuse('base-url', 'baseUrl', 'baseUrl is an HTTPS origin without a trailing slash');
  const pages = listed(valid);
  if (!pages) refuse('pages', 'pages', 'a site needs at least one page');
  const entries = pages.map(({ index, path, lastmod }) => {
    const at = sitePath(path);
    const message = 'a page path starts with one / and has no query, fragment or space';
    if (!at) refuse('page-path', `pages.${index}.path`, message);
    return { url: new URL(at, origin), lastmod: typeof lastmod === 'string' ? lastmod : undefined };
  }).sort(({ url: a }, { url: b }) => a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0);
  const urls = entries.map(({ url, lastmod }) => {
    const modified = lastmod === undefined ? '' : `<lastmod>${escapeXml(lastmod)}</lastmod>`;
    return `  <url><loc>${escapeXml(url.href)}</loc>${modified}</url>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls, '</urlset>', ''].join('\n');
}
