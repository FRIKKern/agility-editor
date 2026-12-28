// The Next starter's one seam to Agility: the site says what each path is (the `site` document AGILITY_SITE_ID names
// in Barkpark, else the sample ../../site.mjs), and the editor's renderer draws a page between the site's header and
// footer, reading its sections from Barkpark with the settings in the environment (docs/SITE.md,
// docs/PAGE-SHAPE.md). Never throws but for a refusal, which fails the build or request.
import { escapeHtml } from '../../../src/canvas/page-render.js';
import { loadSitePath, previewsDrafts, sitePaths } from '../../../src/canvas/site-render.js';
import { siteConfig } from '../../../src/core/page-fetch.js';
import { requestPath } from '../../../src/model/site-paths.js';
import { BARKUI } from '../../barkui.mjs';
import { starterSite } from '../../site-source.mjs';
import sampleSite from '../../site.mjs';

/** A path's segments for the catch-all, decoded as Next hands them: `/` is none. @param {string} path */
const segments = (path) => path.split('/').filter(Boolean).map((segment) => {
  try { return decodeURIComponent(segment); } catch { return segment; }
});

/** The paths `next build` draws ahead, as `[[...path]]` params: pages (drafts only in a preview) and redirects. A
 * site that cannot be read throws its findings, so the build fails. */
export async function staticParams(env = process.env, { fetch, site } = {}) {
  const read = await starterSite(env, { fetch, site, sample: sampleSite });
  if ('refused' in read) throw new Error(read.refused.body);
  return sitePaths(read.site, { drafts: previewsDrafts(siteConfig(env)) }).map((path) => ({ path: segments(path) }));
}

/**
 * The site path for the catch-all's decoded segments (none is `/`). A character the URL parser would not write back
 * as it is (`%`, `?`, `#`, `/`, a backslash, space or control character) is encoded again; any other the site's own
 * path reading encodes or leaves. So `/C%2B%2B` comes out as `/C++`, and nextAnswer looks for its page.
 * @param {unknown} path
 */
export const nextPath = (path) => `/${(Array.isArray(path) ? path : []).map((segment) => String(segment)
  .replace(/[%?#/\\\s\p{Cc}]/gu, (character) => encodeURIComponent(character))).join('/')}`;

/** What Next tells a path by, its decoded segments: `/C%2B%2B` is as `/C++`, and `/a/` as `/a`. @param {string} path */
const asNext = (path) => JSON.stringify(segments(path));

/**
 * The answer for one request path: a page, the sitemap, a redirect, a 404 or a refusal (a site that cannot be read
 * too, with its status). The path itself comes first. Only when it is a 404, the site's first page whose path Next
 * hands alike answers for it, never a redirect.
 */
export async function nextAnswer(path, { env = process.env, fetch, site } = {}) {
  const read = await starterSite(env, { fetch, site, sample: sampleSite });
  if ('refused' in read) return read.refused;
  const config = siteConfig(env), at = requestPath(path);
  const load = (asked) => loadSitePath(read.site, asked, { config, ...(fetch ? { fetch } : {}) });
  const answer = await load(path);
  if (at === null || answer.kind !== 'missing') return answer;
  for (const twin of sitePaths(read.site, { drafts: previewsDrafts(config) })) {
    if (twin === at || asNext(twin) !== asNext(at)) continue;
    const other = await load(twin);
    if (other.kind === 'page' || other.kind === 'refused') return other;
  }
  return answer;
}

/**
 * A drawn page's whole HTML document: its title as text, its stylesheet in one style element (the renderer escapes
 * `<` in it, so nothing it holds can close the element), a robots meta when it is not indexed, then its body.
 */
export function siteDocument({ title, css, body, noindex }) {
  return ['<!doctype html>', '<html lang="en">', '<head>', '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...(noindex ? ['<meta name="robots" content="noindex">'] : []), `<title>${escapeHtml(title)}</title>`,
    `<style>${BARKUI}${css}</style>`, '</head>', '<body>', body, '</body>', '</html>', ''].join('\n');
}

/** The Response for one request path. A refusal throws its findings: never a half-drawn page. */
export async function nextResponse(path, options) {
  const answer = await nextAnswer(path, options);
  if (answer.kind === 'refused') throw new Error(answer.body);
  const body = answer.kind === 'page' ? siteDocument(answer) : answer.body || null;
  return new Response(body, { status: answer.status, headers: answer.headers });
}
