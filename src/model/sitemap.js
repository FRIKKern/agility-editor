// sitemap.xml for a site (src/model/site.js): every published page a search engine may index, at its URL on the
// site's origin, in pathname order, so the same site always writes the same bytes. It reads its own copy of the site
// (readSite), so nothing it is given runs while it writes.
import { readSite } from './site.js';
import { sitePath } from './site-paths.js';

/** @typedef {import('./site.js').Site} Site */

export const SITEMAP_TYPE = 'application/xml; charset=utf-8';

const XML_ENTITIES = /** @type {Record<string, string>} */ ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
});

/** @param {string} value */
export const escapeXml = (value) => value.replace(/[&<>"']/g, (character) => XML_ENTITIES[character]);

/** The pages a sitemap lists: not drafts and not noindex. @param {Site} site */
export function sitemapPages(site) {
  return site.pages.filter(({ draft, noindex }) => draft !== true && noindex !== true);
}

/**
 * The sitemap of a valid site. A site with findings throws with the first as its cause: a host serves no sitemap
 * for a site it cannot read.
 * @param {unknown} site @returns {string}
 */
export function buildSitemap(site) {
  const { site: valid, findings: [finding] } = readSite(site);
  if (!valid) throw new Error(`${finding.path || 'site'}: ${finding.message}`, { cause: finding });
  const { baseUrl } = valid;
  const entries = sitemapPages(valid)
    .map(({ path, lastmod }) => ({ url: new URL(/** @type {string} */ (sitePath(path)), baseUrl), lastmod }))
    .sort(({ url: a }, { url: b }) => a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0);
  const urls = entries.map(({ url, lastmod }) => {
    const modified = lastmod === undefined ? '' : `<lastmod>${escapeXml(lastmod)}</lastmod>`;
    return `  <url><loc>${escapeXml(url.href)}</loc>${modified}</url>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls, '</urlset>', ''].join('\n');
}
