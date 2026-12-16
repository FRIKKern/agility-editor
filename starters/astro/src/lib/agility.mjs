// The Astro starter's one seam to Agility: the site (../../../site.mjs) says what each path is, and the editor's
// renderer draws a page between the site's header and footer, reading its sections from Barkpark with the settings
// in the environment (docs/SITE.md, docs/PAGE-SHAPE.md). Never throws; the route decides what a refusal is.
import { loadSitePath, sitePaths } from '../../../../src/canvas/site-render.js';
import { siteConfig } from '../../../../src/core/page-fetch.js';
import starterSite from '../../../site.mjs';

/** A request path as the rest param `[...path]` takes it, decoded: `/` is undefined. @param {string} path */
function restParam(path) {
  if (path === '/') return undefined;
  try { return decodeURI(path.slice(1)); } catch { return path.slice(1); }
}

/** The paths `astro build` draws, as getStaticPaths entries: pages (drafts only in a preview) and redirects. */
export function staticPaths(env = process.env, site = starterSite) {
  const config = siteConfig(env);
  return sitePaths(site, { drafts: config.perspective !== 'published' })
    .map((path) => ({ params: { path: restParam(path) } }));
}

/** The answer for one request path: a page, the sitemap, a redirect, a 404 or a refusal. */
export const astroAnswer = (path, { env = process.env, fetch, site = starterSite } = {}) =>
  loadSitePath(site, path, { config: siteConfig(env), ...(fetch ? { fetch } : {}) });

/** Any answer but a page as a Response, as an endpoint or a page that is not drawn returns it. */
export const astroResponse = (answer) => new Response(answer.body || null,
  { status: answer.status, headers: answer.headers });
