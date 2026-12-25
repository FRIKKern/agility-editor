// One request path on a site as a website starter serves it (M4, starters/): the site type says what the path is
// (src/core/site-route.js: the sitemap, a redirect, a page or nothing) and the page renderer draws a page between the
// site's header and footer. A page that lists its own sections is drawn from them; one that lists none is read from
// Barkpark by its id with PAGE_QUERY when the host has settings. Never throws: every answer is a status, headers and
// a body, and a refusal names its findings. Every value it reads is own data, read once (site-render-read.js).
import { fetchPage, PERSPECTIVES, readConfig } from '../core/page-fetch.js';
import { readPageShape } from '../core/page-shape.js';
import { routeSite } from '../core/site-route.js';
import { readingOrder } from '../model/place.js';
import { givenHeadings } from '../model/heading-sizes.js';
import { readSite } from '../model/site.js';
import { requestPath } from '../model/site-paths.js';
import { refusalMessage, renderPageShape } from './page-render.js';
import { holds, joined, own, picked, savedMap } from './site-render-read.js';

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
 * `frame` and `headings` as renderPageShape, `mount` as routeSite.
 * @typedef {{ config?: import('../core/page-fetch.js').SiteConfig,
 *   fetch?: NonNullable<Parameters<typeof fetchPage>[2]>['fetch'], drafts?: boolean, frame?: string,
 *   mount?: string, headings?: import('./lead.js').Headings }} SitePathOptions
 */
/** @typedef {{ status: 200, body: Pick<PageShape, 'draft' | 'rev' | 'updatedAt' | 'sections' | 'fields'> }
 *   | { status: number, findings: Finding[] }} PageBody */

const TEXT = 'text/plain; charset=utf-8';
// The renderer writes no script, so a page that says it runs none loses nothing and an injected one never runs.
const PAGE_HEADERS = Object.freeze({ 'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "script-src 'none'" });
const PERSPECTIVE_COUNT = PERSPECTIVES.length;

/** @param {Finding[]} findings @param {number} status @param {'page' | 'site'} what @returns {SiteResponse} */
const refused = (findings, status, what) => ({ kind: 'refused', status, headers: { 'content-type': TEXT },
  body: refusalMessage({ status, findings }, what), findings });
/** @returns {SiteResponse} */
const missing = () => ({ kind: 'missing', status: 404, headers: { 'content-type': TEXT }, body: 'Not found.',
  findings: [] });
/** The parts of `parts` in `slot`, or every one not in the main with `slot` null. @param {unknown} parts
 * @param {string | null} slot @returns {PagePart[]} */
const partsIn = (parts, slot) => picked(parts, (part) => {
  const at = own(part, 'slot');
  return (slot === null ? at !== 'main' : at === slot) ? /** @type {PagePart} */ (part) : undefined;
});

/**
 * Whether `config` reads a preview: a perspective Barkpark has that is not `published`, read as an own data property
 * only. Anything else, a mistyped `Published`, a getter or one only Object.prototype holds too, shows no draft page.
 * @param {unknown} config
 */
export const previewsDrafts = (config) => {
  const perspective = own(config, 'perspective');
  if (perspective === 'published') return false;
  for (let i = 0; i < PERSPECTIVE_COUNT; i++) if (PERSPECTIVES[i] === perspective) return true;
  return false;
};

/**
 * The paths a static build draws ahead: every page's path (draft pages only with `drafts`), then every redirect's
 * source, each as a request path. Nothing for a site with findings: its requests answer the refusal. `drafts` is
 * read once as own data: a getter, a key only Object.prototype holds or a proxy that throws reads as unset.
 * @param {unknown} site @param {{ drafts?: boolean }} [options] @returns {string[]}
 */
export function sitePaths(site, options) {
  const drafts = own(options, 'drafts');
  const valid = own(readSite(site), 'site');
  if (!valid) return [];
  const pages = picked(own(valid, 'pages'), (page) => drafts || own(page, 'draft') !== true
    ? own(page, 'path') : undefined);
  const froms = picked(own(valid, 'redirects'), (redirect) => own(redirect, 'from'));
  return picked(joined([pages, froms]), (path) => /** @type {string} */ (requestPath(path)));
}

/**
 * The page's own sections, fields and revision: its stored sections, else Barkpark's answer for its id (404 when
 * Barkpark has no such page). Sections that share an id with the header or footer the page shows are refused.
 * @param {SitePage} page @param {PagePart[]} parts @param {unknown} config @param {unknown} fetch
 * @returns {Promise<PageBody>}
 */
async function pageBody(page, parts, config, fetch) {
  if (holds(page, 'sections') || !config) {
    const sections = picked(partsIn(parts, 'main'), (part) => /** @type {Section} */ (own(part, 'section')));
    return { status: 200, body: { draft: false, rev: 'site', updatedAt: null, sections, fields: [] } };
  }
  const fetched = await fetchPage(/** @type {never} */ (config), /** @type {string} */ (own(page, 'id')),
    /** @type {never} */ (fetch ? { __proto__: null, fetch } : { __proto__: null }));
  const status = /** @type {number} */ (own(fetched, 'status'));
  if (status !== 200) return { status, findings: /** @type {Finding[]} */ (own(fetched, 'findings')) };
  if (own(fetched, 'page') === null) return { status: 404, findings: [] };
  const read = readPageShape(own(fetched, 'page')), shape = /** @type {PageShape | null} */ (own(read, 'page'));
  if (!shape) return { status: 422, findings: /** @type {Finding[]} */ (own(read, 'findings')) };
  const shown = savedMap();
  const others = partsIn(parts, null);
  for (let i = 0; i < others.length; i++) shown.set(own(own(others[i], 'section'), 'id'), own(others[i], 'slot'));
  const clash = picked(own(shape, 'sections'), (section, i) => {
    const id = own(section, 'id');
    return shown.has(id) ? { code: 'section-id', path: `sections.${i}.id`,
      message: `the site's ${shown.get(id)} has this section id` } : undefined;
  });
  return clash.length ? { status: 422, findings: clash } : { status: 200, body: shape };
}

/**
 * The answer for one request path on `site`: the sitemap at /sitemap.xml, a redirect with its status and a
 * root-relative or absolute Location, a page drawn between the header and footer it shows, or 404. A site or page
 * that breaks its type is refused with 422 and its findings, nothing drawn; a Barkpark that fails is its 500 or 502.
 * Each option is read once, as an own data property: null options, a getter, a key only Object.prototype holds, or a
 * proxy that throws or is revoked reads as unset, as renderPageShape reads its options. Only `headings` as a getter is
 * refused. The config is copied once, as readConfig reads it, so routing and fetching see the same perspective.
 * @param {unknown} site @param {unknown} path @param {SitePathOptions} [given] @returns {Promise<SiteResponse>}
 */
export async function loadSitePath(site, path, given) {
  try {
    const options = { __proto__: null, config: own(given, 'config'), fetch: own(given, 'fetch'),
      drafts: own(given, 'drafts'), frame: own(given, 'frame'), mount: own(given, 'mount') ?? '',
      headings: givenHeadings(given) };
    const config = options.config ? readConfig(options.config) : undefined;
    const drafts = options.drafts ?? previewsDrafts(config);
    const answer = routeSite(site, typeof path === 'string' ? path : '',
      { __proto__: null, mount: options.mount, drafts });
    const kind = own(answer, 'kind'), findings = /** @type {Finding[]} */ (own(answer, 'findings'));
    if (kind === 'invalid') return refused(findings, 422, 'site');
    if (kind === 'missing') return missing();
    if (kind === 'sitemap') return { kind: 'sitemap', status: 200,
      headers: { 'content-type': /** @type {string} */ (own(answer, 'type')) },
      body: /** @type {string} */ (own(answer, 'body')), findings: [] };
    if (kind === 'redirect') return { kind: 'redirect', status: /** @type {number} */ (own(answer, 'status')),
      headers: { location: /** @type {string} */ (own(answer, 'location')) }, body: '', findings: [] };
    if (kind !== 'page') return missing();
    const page = /** @type {SitePage} */ (own(answer, 'page')), parts = own(answer, 'parts');
    const answered = await pageBody(page, /** @type {PagePart[]} */ (parts), config, options.fetch);
    const status = own(answered, 'status');
    if (status === 404) return missing();
    if (status !== 200) return refused(/** @type {Finding[]} */ (own(answered, 'findings')),
      /** @type {number} */ (status), 'page');
    const body = own(answered, 'body');
    const mains = picked(own(body, 'sections'), (section) => ({ slot: 'main', section }));
    const placed = joined([partsIn(parts, 'header'), mains, partsIn(parts, 'footer')]);
    const sections = picked(placed, (part) => own(part, 'section'));
    const order = picked(sections, (section) => readingOrder(/** @type {never} */ (section)));
    const draft = own(page, 'draft') === true || own(body, 'draft') === true;
    const drawn = renderPageShape({ id: own(page, 'id'), draft, rev: own(body, 'rev'),
      updatedAt: own(body, 'updatedAt'), sections, fields: own(body, 'fields'), readingOrder: joined(order) },
    { __proto__: null, frame: options.frame, headings: options.headings,
      slots: picked(placed, (part) => own(part, 'slot')) });
    if (own(drawn, 'status') !== 200) return refused(/** @type {Finding[]} */ (own(drawn, 'findings')),
      /** @type {number} */ (own(drawn, 'status')), 'page');
    const noindex = draft || own(page, 'noindex') === true;
    /** @type {Record<string, string>} */
    const headers = { 'content-type': PAGE_HEADERS['content-type'],
      'content-security-policy': PAGE_HEADERS['content-security-policy'],
      ...(noindex ? { 'x-robots-tag': 'noindex' } : {}) };
    return { kind: 'page', status: 200, headers, body: /** @type {string} */ (own(drawn, 'html')), findings: [],
      title: /** @type {string} */ (own(page, 'title')), css: /** @type {string} */ (own(drawn, 'css')), noindex };
  } catch {
    return refused([{ code: 'render', path: '', message: 'the path could not be answered' }], 500, 'page');
  }
}
