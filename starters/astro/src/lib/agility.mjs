// The Astro starter's one seam to Agility: the site says what each path is (the `site` document AGILITY_SITE_ID names
// in Barkpark, else the sample ../../../site.mjs), and the editor's renderer draws a page between the site's header
// and footer, reading its sections from Barkpark with the settings in the environment (docs/SITE.md,
// docs/PAGE-SHAPE.md). Never throws but in staticPaths; the route decides what a refusal is.
import { loadSitePath, previewsDrafts, sitePaths } from '../../../../src/canvas/site-render.js';
import { siteConfig } from '../../../../src/core/page-fetch.js';
import { requestPath } from '../../../../src/model/site-paths.js';
import { starterSite } from '../../../site-source.mjs';
import sampleSite from '../../../site.mjs';

/** A request path as the rest param `[...path]` takes it, decoded: `/` is undefined. @param {string} path */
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
 * The path to ask for by the rest param, which Astro hands decoded as restParam makes it (`/` is undefined or empty):
 * `/a%20b` comes out as `/a b`, and astroAnswer finds its page. Not Astro.url.pathname: a static build in the default
 * directory format asks for `/about/`, which is not `/about`.
 * @param {unknown} path
 */
export const astroPath = (path) => typeof path === 'string' && path ? `/${path}` : '/';

/**
 * The answer for one request path: a page, the sitemap, a redirect, a 404 or a refusal (a site that cannot be read
 * too, with its status). A path that is a 404, and is not itself one of the paths staticPaths draws, may be one Astro
 * decoded: the first of those paths that decodes to it answers, but only with a page. A redirect there could lead the
 * reader back here, so it stays a 404, and so does a page that cannot be drawn.
 */
export async function astroAnswer(path, { env = process.env, fetch, site } = {}) {
  const read = await starterSite(env, { fetch, site, sample: sampleSite });
  if ('refused' in read) return read.refused;
  const config = siteConfig(env);
  const load = (asked) => loadSitePath(read.site, asked, { config, ...(fetch ? { fetch } : {}) });
  const answer = await load(path);
  if (answer.kind !== 'missing') return answer;
  const paths = sitePaths(read.site, { drafts: previewsDrafts(config) });
  if (paths.includes(requestPath(path))) return answer;
  const stored = paths.find((at) => astroPath(restParam(at)) === path);
  const decoded = stored === undefined ? answer : await load(stored);
  return decoded.kind === 'page' ? decoded : answer;
}

/** Any answer but a page as a Response, as an endpoint or a page that is not drawn returns it. */
export const astroResponse = (answer) => new Response(answer.body || null,
  { status: answer.status, headers: answer.headers });
