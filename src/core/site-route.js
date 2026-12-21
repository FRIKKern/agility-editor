// What a host answers for one request path on a site (src/model/site.js): its sitemap, a redirect, a page with its
// header and footer, or nothing there. Pure and host-neutral: the dev server serves it under /site, and a site
// builder can serve it at its root. Redirects answer before pages, as hosts run them; validateSite refuses a
// redirect that would hide a page, so the order only matters for a site no one checked. Every field of the copy is
// read as its own data: one that only Object.prototype supplies is absent, so a polluted prototype adds no page,
// redirect, section or draft flag.
import { composePage, readSite } from '../model/site.js';
import { ORIGIN, redirectTarget, requestPath, siteOrigin, SITEMAP_PATH } from '../model/site-paths.js';
import { buildSitemap, SITEMAP_TYPE } from '../model/sitemap.js';
import { ownValue } from './page-fetch.js';
import { newMemo } from './page-fetch-read.js';

const isArray = Array.isArray;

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
/** @typedef {import('./page-fetch-read.js').Memo} Memo */

/** `record`'s own list `key`, or none. @param {unknown} record @param {string} key @param {Memo} memo
 * @returns {unknown[]} */
function ownList(record, key, memo) {
  const list = ownValue(record, key, memo);
  return isArray(list) ? list : [];
}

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
 * site stays root-relative, under `mount` when there is one; one elsewhere stays absolute. Only the site's own
 * baseUrl puts an absolute target on the site. Null when the target is not one.
 * @param {string} origin @param {unknown} to @param {string} mount @returns {string | null}
 */
function location(origin, to, mount) {
  const target = redirectTarget(to, origin);
  if (!target || typeof to !== 'string') return null;
  const { url, local } = target;
  if (local === null) return url.href;
  const relative = `${url.pathname}${url.search}${url.hash}`;
  return mount || to.startsWith('/') ? `${mount}${relative}` : url.href;
}

/** The first of `redirects` from `at` with its own from, to and status, as an answer; else null.
 * @param {unknown[]} redirects @param {string} at @param {string} origin @param {string} mount @param {Memo} memo
 * @returns {SiteAnswer | null} */
function redirectAnswer(redirects, at, origin, mount, memo) {
  for (let index = 0; index < redirects.length; index++) {
    const redirect = redirects[index];
    if (requestPath(ownValue(redirect, 'from', memo)) !== at) continue;
    const status = ownValue(redirect, 'status', memo), to = location(origin, ownValue(redirect, 'to', memo), mount);
    return typeof status === 'number' && to !== null ? { kind: 'redirect', status, location: to } : null;
  }
  return null;
}

/**
 * The answer for `path` (a request target, query and fragment ignored). A draft page is missing unless `drafts`.
 * `mount` is a prefix such as `/site` the host serves the site under; paths outside it are missing. Options are
 * RouteOptions read as data (page-fetch.js's ownValue): a getter, a proxy that throws or a mount that is not a string
 * reads as unset, `drafts` previews only when it is true, and a path that is not a string is missing. One memo
 * serves the whole call, so each object (options, the copy, each page and redirect) is read once.
 * @param {unknown} site @param {unknown} path @param {unknown} [options] @returns {SiteAnswer}
 */
export function routeSite(site, path, options) {
  // Route a copy: a value with getters or a proxy is a finding here, never a throw or a second, different read.
  const { site: valid, findings } = readSite(site);
  if (!valid) return { kind: 'invalid', status: 500, findings };
  const memo = newMemo(), own = ownValue(options, 'mount', memo), drafts = ownValue(options, 'drafts', memo) === true;
  const mount = typeof own === 'string' ? own : '';
  const inside = unmount(path, mount);
  const at = inside === null ? null : requestPath(inside);
  if (at === null) return { kind: 'missing', status: 404 };
  if (at === SITEMAP_PATH) return { kind: 'sitemap', status: 200, type: SITEMAP_TYPE, body: buildSitemap(valid) };
  // A redirect from `at` that lacks its own target or status answers nothing, and hides no page behind it.
  const origin = siteOrigin(ownValue(valid, 'baseUrl', memo)) ?? ORIGIN;
  const redirect = redirectAnswer(ownList(valid, 'redirects', memo), at, origin, mount, memo);
  if (redirect) return redirect;
  const pages = ownList(valid, 'pages', memo);
  for (let index = 0; index < pages.length; index++) {
    const page = /** @type {SitePage} */ (pages[index]);
    if (requestPath(ownValue(page, 'path', memo)) !== at) continue;
    if (ownValue(page, 'draft', memo) === true && !drafts) break;
    // composePage reads these fields only: each is the page's or site's own, or undefined, never a prototype's.
    const globalSections = ownValue(valid, 'globalSections', memo);
    const shared = /** @type {Site} */ (/** @type {unknown} */ ({ globalSections }));
    const view = /** @type {SitePage} */ (/** @type {unknown} */ (
      { globals: ownValue(page, 'globals', memo), sections: ownValue(page, 'sections', memo) }));
    return { kind: 'page', status: 200, page, parts: composePage(shared, view) };
  }
  return { kind: 'missing', status: 404 };
}
