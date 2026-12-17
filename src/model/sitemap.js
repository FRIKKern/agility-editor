// sitemap.xml for a site (src/model/site.js): every published page a search engine may index, at its URL on the
// site's origin, in pathname order, so the same site always writes the same bytes. It reads its own copy of the site
// (readSite), so nothing it is given runs while it writes. Pages, origin, paths and dates are read as own data, once:
// no prototype supplies a page, a field or the origin, and no getter or proxy trap runs.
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

/** The pages a sitemap lists, each with its index and its own path and lastmod, or null when the site's own `pages`
 * is not a dense list. A page is listed only when it is an object whose own draft and noindex are each missing or
 * not true: an accessor or a trap that throws on either is never listed.
 * @param {unknown} site @returns {Listed[] | null} */
function listed(site) {
  const pages = own(site, 'pages');
  const length = denseLength(pages);
  if (length < 0) return null;
  /** @type {Listed[]} */ const list = [];
  for (let index = 0; index < length; index++) {
    const page = own(pages, String(index));
    if (page === null || typeof page !== 'object') continue;
    const draft = own(page, 'draft'), noindex = own(page, 'noindex');
    if (draft === true || noindex === true || draft === UNREADABLE || noindex === UNREADABLE) continue;
    const path = own(page, 'path'), lastmod = own(page, 'lastmod');
    const item = { index, page: /** @type {SitePage} */ (page), path, lastmod };
    // Defined, not pushed, so a setter on Array.prototype never sees a page.
    Object.defineProperty(list, list.length, { value: item, writable: true, enumerable: true, configurable: true });
  }
  return list;
}

/** The pages a sitemap lists: not drafts and not noindex. A site whose own `pages` is not a dense list lists none.
 * Never throws. @param {unknown} site @returns {SitePage[]} */
export function sitemapPages(site) {
  return (listed(site) ?? []).map(({ page }) => page);
}

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new Error(`${path}: ${message}`, { cause: { code, path, message } });
}

/**
 * The sitemap of a valid site. A site with findings throws with the first as its cause: a host serves no sitemap
 * for a site it cannot read. Neither is a site whose own origin, pages or listed paths only a prototype supplies.
 * @param {unknown} site @returns {string}
 */
export function buildSitemap(site) {
  const { site: valid, findings: [finding] } = readSite(site);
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
