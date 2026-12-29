// The Astro starter's one seam to Agility: the site says what each path is (the `site` document AGILITY_SITE_ID names
// in Barkpark, else the sample ../../../site.mjs), and the editor's renderer draws a page between the site's header
// and footer, reading its sections from Barkpark with the settings in the environment (docs/SITE.md,
// docs/PAGE-SHAPE.md). Never throws but in staticPaths; the route decides what a refusal is.
import { loadSitePath, previewsDrafts, sitePaths } from '../../../../src/canvas/site-render.js';
import { siteConfig } from '../../../../src/core/page-fetch.js';
import { requestPath } from '../../../../src/model/site-paths.js';
import { starterSite } from '../../../site-source.mjs';
import sampleSite from '../../../site.mjs';

/** The static entry after one decodeURI pass. `/` is undefined. @param {string} path */
function restParam(path) {
  if (path === '/') return undefined;
  try { return decodeURI(path.slice(1)); } catch { return path.slice(1); }
}

/** The paths `astro build` draws, as getStaticPaths entries: pages (drafts only in a preview) and redirects. A site
 * that cannot be read throws its findings, so the build fails. */
export async function staticPaths(env = process.env, { fetch, site } = {}) {
  const read = await starterSite(env, { fetch, site, sample: sampleSite });
  if ('refused' in read) throw new Error(read.refused.body);
  return sitePaths(read.site, { drafts: previewsDrafts(siteConfig(env)) })
    .map((path) => ({ params: { path: restParam(path) } }));
}

/**
 * The site path for Astro's decoded rest param (`/` is undefined or empty). Avoid
 * Astro.url.pathname: a static build in the default directory format asks for `/about/`, which is not `/about`.
 * @param {unknown} path
 */
export const astroPath = (path) => typeof path === 'string' && path ? `/${path}` : '/';

/** Astro decodes repeatedly. Each change shortens the path. A final literal % can throw. @param {string} path */
function decodedPath(path) {
  while (path.includes('%')) {
    let next;
    try { next = decodeURI(path); } catch { break; }
    if (next.length >= path.length) break;
    path = next;
  }
  return path;
}

/** Keep direct answers and misses at stored paths. Else only a unique page can answer.
 * Count hidden drafts and redirects too, so another page cannot answer for them on fallback. */
export async function astroAnswer(path, { env = process.env, fetch, site } = {}) {
  const read = await starterSite(env, { fetch, site, sample: sampleSite });
  if ('refused' in read) return read.refused;
  const config = siteConfig(env);
  const load = (asked) => loadSitePath(read.site, asked, { config, ...(fetch ? { fetch } : {}) });
  const answer = await load(path);
  if (answer.kind !== 'missing') return answer;
  const paths = sitePaths(read.site, { drafts: true });
  if (paths.includes(requestPath(path))) return answer;
  const alike = paths.filter((at) => decodedPath(at) === path);
  const decoded = alike.length === 1 ? await load(alike[0]) : answer;
  return decoded.kind === 'redirect' ? answer : decoded;
}

/** Any answer but a page as a Response, as an endpoint or a page that is not drawn returns it. */
export const astroResponse = (answer) => new Response(answer.body || null,
  { status: answer.status, headers: answer.headers });
