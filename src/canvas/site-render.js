// One request path on a site as a website starter serves it (M4, starters/): the site type says what the path is
// (src/core/site-route.js: the sitemap, a redirect, a page or nothing) and the page renderer draws a page between the
// site's header and footer. A page that lists its own sections is drawn from them; one that lists none is read from
// Barkpark by its id with PAGE_QUERY when the host has settings. Never throws: every answer is a status, headers and
// a body, and a refusal names its findings.
import { fetchPage, ownValue, PERSPECTIVES, readConfig } from '../core/page-fetch.js';
import { readPageShape } from '../core/page-shape.js';
import { routeSite } from '../core/site-route.js';
import { readingOrder } from '../model/place.js';
import { readSite } from '../model/site.js';
import { requestPath } from '../model/site-paths.js';
import { refusalMessage, renderPageShape } from './page-render.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/site.js').SitePage} SitePage */
/** @typedef {import('../model/site.js').PagePart} PagePart */
/** @typedef {import('../core/page-shape.js').PageShape} PageShape */
/**
 * What a host sends for one path. A page's `body` is its drawn header, main and footer; the framework writes the
 * document around it with its `title`, its `css` in a style element and, when `noindex`, a robots meta. A refusal's
 * body is the line to raise.
 * @typedef {{ kind: 'page' | 'sitemap' | 'redirect' | 'missing' | 'refused', status: number,
 *   headers: Record<string, string>, body: string, findings: Finding[], title?: string, css?: string,
 *   noindex?: boolean }} SiteResponse
 */
/**
 * `config` reads a page without sections from Barkpark, with `fetch` in place of the global one. `drafts` shows
 * draft pages, as a preview does; unset, it is previewsDrafts(config).
 * `frame` as renderPageShape, `mount` as routeSite.
 * @typedef {{ config?: import('../core/page-fetch.js').SiteConfig,
 *   fetch?: NonNullable<Parameters<typeof fetchPage>[2]>['fetch'], drafts?: boolean, frame?: string,
 *   mount?: string }} SitePathOptions
 */
/** @typedef {{ status: 200, body: Pick<PageShape, 'draft' | 'rev' | 'updatedAt' | 'sections' | 'fields'> }
 *   | { status: number, findings: Finding[] }} PageBody */

const TEXT = 'text/plain; charset=utf-8';
// The renderer writes no script, so a page that says it runs none loses nothing and an injected one never runs.
const PAGE_HEADERS = Object.freeze({ 'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "script-src 'none'" });

/** @param {Finding[]} findings @param {number} status @param {'page' | 'site'} what @returns {SiteResponse} */
const refused = (findings, status, what) => ({ kind: 'refused', status, headers: { 'content-type': TEXT },
  body: refusalMessage({ status, findings }, what), findings });
/** @returns {SiteResponse} */
const missing = () => ({ kind: 'missing', status: 404, headers: { 'content-type': TEXT }, body: 'Not found.',
  findings: [] });

/**
 * Whether `config` reads a preview: a perspective Barkpark has that is not `published`, read as an own data property
 * only. Anything else, a mistyped `Published`, a getter or one only Object.prototype holds too, shows no draft page.
 * @param {unknown} config
 */
export const previewsDrafts = (config) => {
  const perspective = ownValue(config, 'perspective');
  return perspective !== 'published' && PERSPECTIVES.includes(/** @type {string} */ (perspective));
};

/**
 * The paths a static build draws ahead: every page's path (draft pages only with `drafts`), then every redirect's
 * source, each as a request path. Nothing for a site with findings: its requests answer the refusal.
 * @param {unknown} site @param {{ drafts?: boolean }} [options] @returns {string[]}
 */
export function sitePaths(site, { drafts = false } = {}) {
  const { site: valid } = readSite(site);
  if (!valid) return [];
  const pages = valid.pages.filter((page) => drafts || page.draft !== true).map((page) => page.path);
  return [...pages, ...(valid.redirects ?? []).map((redirect) => redirect.from)]
    .map((path) => /** @type {string} */ (requestPath(path)));
}

/**
 * The page's own sections, fields and revision: its stored sections, else Barkpark's answer for its id (404 when
 * Barkpark has no such page). Sections that share an id with the header or footer the page shows are refused.
 * @param {SitePage} page @param {PagePart[]} parts @param {Pick<SitePathOptions, 'config' | 'fetch'>} read the
 * options as loadSitePath read them @returns {Promise<PageBody>}
 */
async function pageBody(page, parts, { config, fetch }) {
  if (Object.hasOwn(page, 'sections') || !config) {
    const sections = parts.filter((part) => part.slot === 'main').map((part) => part.section);
    return { status: 200, body: { draft: false, rev: 'site', updatedAt: null, sections, fields: [] } };
  }
  const fetched = await fetchPage(config, page.id, fetch ? { fetch } : {});
  if (fetched.status !== 200) return fetched;
  if (fetched.page === null) return { status: 404, findings: [] };
  const { page: shape, findings } = readPageShape(fetched.page);
  if (!shape) return { status: 422, findings };
  const shown = new Map(parts.filter((part) => part.slot !== 'main').map(({ slot, section }) => [section.id, slot]));
  const clash = shape.sections.flatMap(({ id }, i) => shown.has(id) ? [{ code: 'section-id',
    path: `sections.${i}.id`, message: `the site's ${shown.get(id)} has this section id` }] : []);
  return clash.length ? { status: 422, findings: clash } : { status: 200, body: shape };
}

/**
 * The answer for one request path on `site`: the sitemap at /sitemap.xml, a redirect with its status and a
 * root-relative or absolute Location, a page drawn between the header and footer it shows, or 404. A site or page
 * that breaks its type is refused with 422 and its findings, nothing drawn; a Barkpark that fails is its 500 or 502.
 * Each option is read once, as an own data property: null options, a getter, a key only Object.prototype holds, or a
 * proxy that throws or is revoked reads as unset, as renderPageShape reads its options. The config is copied once,
 * as readConfig reads it, so routing and fetching see the same perspective.
 * @param {unknown} site @param {unknown} path @param {SitePathOptions} [given] @returns {Promise<SiteResponse>}
 */
export async function loadSitePath(site, path, given) {
  try {
    /** @type {{ __proto__: null, config?: unknown, fetch?: unknown, drafts?: unknown, frame?: unknown,
     *   mount?: unknown }} */
    const options = { __proto__: null, config: ownValue(given, 'config'), fetch: ownValue(given, 'fetch'),
      drafts: ownValue(given, 'drafts'), frame: ownValue(given, 'frame'), mount: ownValue(given, 'mount') };
    const config = options.config ? readConfig(options.config) : undefined;
    const fetch = /** @type {SitePathOptions['fetch']} */ (options.fetch);
    const frame = options.frame, mount = options.mount ?? '';
    const drafts = options.drafts ?? previewsDrafts(config);
    const answer = routeSite(site, typeof path === 'string' ? path : '', { mount, drafts });
    if (answer.kind === 'invalid') return refused(answer.findings, 422, 'site');
    if (answer.kind === 'missing') return missing();
    if (answer.kind === 'sitemap') return { kind: 'sitemap', status: 200, headers: { 'content-type': answer.type },
      body: answer.body, findings: [] };
    if (answer.kind === 'redirect') return { kind: 'redirect', status: answer.status,
      headers: { location: answer.location }, body: '', findings: [] };
    const { page, parts } = answer;
    const own = await pageBody(page, parts, { config, fetch });
    if (own.status === 404) return missing();
    if (!('body' in own)) return refused(own.findings, own.status, 'page');
    const { body } = own;
    const at = (/** @type {PagePart['slot']} */ slot) => parts.filter((part) => part.slot === slot);
    const placed = [...at('header'), ...body.sections.map((section) => ({ slot: 'main', section })), ...at('footer')];
    const sections = placed.map((part) => part.section);
    const draft = page.draft === true || body.draft;
    const drawn = renderPageShape({ id: page.id, draft, rev: body.rev, updatedAt: body.updatedAt, sections,
      fields: body.fields, readingOrder: sections.flatMap((section) => readingOrder(section)) },
    { frame, slots: placed.map((part) => part.slot) });
    if (drawn.status !== 200) return refused(drawn.findings, drawn.status, 'page');
    const noindex = draft || page.noindex === true;
    return { kind: 'page', status: 200, headers: { ...PAGE_HEADERS, ...(noindex ? { 'x-robots-tag': 'noindex' } : {}) },
      body: drawn.html, findings: [], title: page.title, css: drawn.css, noindex };
  } catch {
    return refused([{ code: 'render', path: '', message: 'the path could not be answered' }], 500, 'page');
  }
}
