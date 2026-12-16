// Where both starters read their site (docs/SITE.md): the `site` document AGILITY_SITE_ID names, from Barkpark with
// fetchSite and the same settings pages are read with, or the sample site (./site.mjs) when AGILITY_SITE_ID is unset.
// A site that is set but cannot be read is a refusal with fetchSite's status, never the sample. Never throws.
import { refusalMessage } from '../src/canvas/page-render.js';
import { previewsDrafts } from '../src/canvas/site-render.js';
import { siteConfig } from '../src/core/page-fetch.js';
import { fetchSite } from '../src/core/site-fetch.js';

/** @typedef {import('../src/canvas/site-render.js').SiteResponse} SiteResponse */
/** @typedef {import('../src/core/page-fetch.js').Fetch} Fetch */
/** @typedef {{ site: unknown, from: 'given' | 'sample' | 'barkpark' } | { refused: SiteResponse }} StarterSite */

/** The site id AGILITY_SITE_ID names, trimmed: '' when it is unset or blank, so the sample is served.
 * @param {Record<string, string | undefined>} env */
export const liveSiteId = (env) => typeof env?.AGILITY_SITE_ID === 'string' ? env.AGILITY_SITE_ID.trim() : '';

/** @typedef {import('../src/model/types.js').Finding} Finding */
/** @param {number} status @param {Finding[]} findings @returns {{ refused: SiteResponse }} */
const refuse = (status, findings) => ({ refused: { kind: 'refused', status,
  headers: { 'content-type': 'text/plain; charset=utf-8' }, body: refusalMessage({ status, findings }, 'site'),
  findings } });

/**
 * The site a starter serves: `site` when one is given, else the Barkpark site AGILITY_SITE_ID names, else `sample`.
 * A Barkpark site is read in the perspective the pages are (`published` unless AGILITY_PERSPECTIVE says otherwise);
 * a `drafts.` id outside a drafts preview is refused before Barkpark is asked, so a published starter never serves
 * a draft site. In a preview every page of a Barkpark site is `noindex`, and so out of the sitemap: SITE_QUERY's
 * answer does not say whether a draft was laid over the site, so none of it is offered to search engines.
 * Every way the read fails is refused with fetchSite's status: 404 no such site, 422 it breaks the site type, 500
 * settings that cannot make a query, 502 Barkpark could not answer.
 * @param {Record<string, string | undefined>} env
 * @param {{ fetch?: Fetch, site?: unknown, sample: unknown }} options
 * @returns {Promise<StarterSite>}
 */
export async function starterSite(env, { fetch, site, sample }) {
  if (site !== undefined) return { site, from: 'given' };
  const id = liveSiteId(env);
  if (!id) return { site: sample, from: 'sample' };
  const config = siteConfig(env);
  if (id.startsWith('drafts.') && !previewsDrafts(config)) return refuse(500, [{ code: 'config', path: 'id',
    message: 'AGILITY_SITE_ID names a draft; a draft site is read only in a drafts preview' }]);
  const got = await fetchSite(id, { config, ...(fetch ? { fetch } : {}) });
  if (got.status !== 200) return refuse(got.status, got.findings);
  if (!previewsDrafts(config)) return { site: got.site, from: 'barkpark' };
  const pages = got.site.pages.map((page) => ({ ...page, noindex: true }));
  return { site: { ...got.site, pages }, from: 'barkpark' };
}
