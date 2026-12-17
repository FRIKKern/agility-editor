// What a host answers for one request path on a site (src/model/site.js): its sitemap, a redirect, a page with its
// header and footer, or nothing there. Pure and host-neutral: the dev server serves it under /site, and a site
// builder can serve it at its root. Redirects answer before pages, as hosts run them; validateSite refuses a
// redirect that would hide a page, so the order only matters for a site no one checked.
import { composePage, readSite } from '../model/site.js';
import { redirectTarget, requestPath, siteOrigin, SITEMAP_PATH } from '../model/site-paths.js';
import { buildSitemap, SITEMAP_TYPE } from '../model/sitemap.js';
import { ownValue } from './page-fetch.js';

/** @typedef {import('../model/site.js').Site} Site */
/** @typedef {import('../model/site.js').SitePage} SitePage */
/** @typedef {import('../model/site.js').PagePart} PagePart */
/** @typedef {import('../model/types.js').Finding} Finding */
/**
 * @typedef {{ kind: 'sitemap', status: 200, type: string, body: string }
 *   | { kind: 'redirect', status: number, location: string }
 *   | { kind: 'page', status: 200, page: SitePage, parts: PagePart[] }
 *   | { kind: 'missing', status: 404 }
 *   | { kind: 'invalid', status: 500, findings: Finding[] }} SiteAnswer
 */
/** @typedef {{ mount?: string, drafts?: boolean }} RouteOptions */

/** @param {unknown} path @param {string} mount @returns {string | null} the site path under `mount` */
function unmount(path, mount) {
  if (typeof path !== 'string') return null;
  if (!mount) return path;
  if (path === mount) return '/';
  return path.startsWith(`${mount}/`) || path.startsWith(`${mount}?`) || path.startsWith(`${mount}#`)
    ? path.slice(mount.length).replace(/^(?=[?#])/, '/') : null;
}

/**
 * The redirect's Location: as the URL parser writes it (percent-encoded, so a header can carry it). A target on the
 * site stays root-relative, under `mount` when there is one; one elsewhere stays absolute.
 * @param {Site} site @param {string} to @param {string} mount
 */
function location(site, to, mount) {
  const target = /** @type {NonNullable<ReturnType<typeof redirectTarget>>} */ (
    redirectTarget(to, /** @type {string} */ (siteOrigin(site.baseUrl))));
  const { url, local } = target;
  if (local === null) return url.href;
  const relative = `${url.pathname}${url.search}${url.hash}`;
  return mount || to.startsWith('/') ? `${mount}${relative}` : url.href;
}

/**
 * The answer for `path` (a request target, query and fragment ignored). A draft page is missing unless `drafts`.
 * `mount` is a prefix such as `/site` the host serves the site under; paths outside it are missing. Options are
 * RouteOptions read as data (page-fetch.js's ownValue): a getter, a proxy that throws or a mount that is not a string
 * reads as unset, and a path that is not a string is missing.
 * @param {unknown} site @param {unknown} path @param {unknown} [options] @returns {SiteAnswer}
 */
export function routeSite(site, path, options) {
  // Route a copy: a value with getters or a proxy is a finding here, never a throw or a second, different read.
  const { site: valid, findings } = readSite(site);
  if (!valid) return { kind: 'invalid', status: 500, findings };
  const own = ownValue(options, 'mount'), drafts = ownValue(options, 'drafts');
  const mount = typeof own === 'string' ? own : '';
  const inside = unmount(path, mount);
  const at = inside === null ? null : requestPath(inside);
  if (at === null) return { kind: 'missing', status: 404 };
  if (at === SITEMAP_PATH) return { kind: 'sitemap', status: 200, type: SITEMAP_TYPE, body: buildSitemap(valid) };
  const redirect = (valid.redirects ?? []).find(({ from }) => requestPath(from) === at);
  if (redirect) return { kind: 'redirect', status: redirect.status, location: location(valid, redirect.to, mount) };
  const page = valid.pages.find((candidate) => requestPath(candidate.path) === at);
  if (!page || (page.draft === true && !drafts)) return { kind: 'missing', status: 404 };
  return { kind: 'page', status: 200, page, parts: composePage(valid, page) };
}
