// The site type (M4): pages at paths, the header and footer sections pages share, and redirects. Pure: findings,
// never throws. src/core/site-route.js answers requests over a valid site; src/model/sitemap.js lists its pages.
// Paths and URLs are read by site-paths.js, redirects by site-redirects.js.
import { copyData } from './intent.js';
import { validateSection } from './place.js';
import { checkRedirects } from './site-redirects.js';
import { ORIGIN, sitePath, SITEMAP_PATH, siteOrigin } from './site-paths.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').Section} Section */
/** @typedef {(code: string, path: string, message: string) => void} AddFinding */
/** @typedef {'header' | 'footer'} GlobalSlot */
/**
 * A page at one path. Without `globals` it shows every global section the site has; `[]` shows none. A draft page
 * is never in the sitemap, and a host shows it only when it previews drafts.
 * @typedef {{ id: string, path: string, title: string, draft?: boolean, noindex?: boolean, lastmod?: string,
 *   sections?: Section[], globals?: GlobalSlot[] }} SitePage
 */
/** @typedef {{ from: string, to: string, status: 301 | 302 | 307 | 308 }} Redirect */
/**
 * @typedef {object} Site
 * @property {'site'} type
 * @property {string} id
 * @property {string} baseUrl an HTTPS origin, no trailing slash
 * @property {SitePage[]} pages
 * @property {{ header?: Section, footer?: Section }} [globalSections]
 * @property {Redirect[]} [redirects]
 */
/** @typedef {{ slot: GlobalSlot | 'main', section: Section }} PagePart */

/** Global sections in the order a page draws them around its own: header first, footer last. */
export const GLOBAL_SLOTS = /** @type {readonly GlobalSlot[]} */ (Object.freeze(['header', 'footer']));

// W3C Datetime as sitemaps take it: a day, or a day and a time to the minute or second with a zone.
const LASTMOD = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-][01]\d:[0-5]\d))?$/;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isPlainObject = (value) => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
/** @param {unknown} value @returns {value is string} */
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

/** The global sections `page` shows, by slot, in drawing order. @param {Site} site @param {SitePage} page */
export function pageGlobals(site, page) {
  const all = site.globalSections ?? {};
  const asked = Array.isArray(page.globals) ? page.globals : GLOBAL_SLOTS.filter((slot) => Object.hasOwn(all, slot));
  return GLOBAL_SLOTS.filter((slot) => asked.includes(slot) && Object.hasOwn(all, slot));
}

/**
 * The page as a reader gets it: its header, its own sections, then its footer.
 * @param {Site} site @param {SitePage} page @returns {PagePart[]}
 */
export function composePage(site, page) {
  const globals = pageGlobals(site, page);
  const shared = (/** @type {GlobalSlot} */ slot) => globals.includes(slot)
    ? [{ slot, section: /** @type {Section} */ (site.globalSections?.[slot]) }] : [];
  const own = (page.sections ?? []).map((section) => ({ slot: /** @type {const} */ ('main'), section }));
  return [...shared('header'), ...own, ...shared('footer')];
}

/** @param {unknown} section @param {string} at @param {AddFinding} add @returns {string | null} its id */
function checkSection(section, at, add) {
  let findings;
  try {
    findings = validateSection(section);
  } catch {
    findings = [{ code: 'section', path: '', message: 'a section needs well-formed blocks and layout' }];
  }
  for (const { code, path, message } of findings) add(code, path ? `${at}.${path}` : at, message);
  const id = isPlainObject(section) ? section.id : undefined;
  if (findings.length === 0 && !hasText(id)) add('section-id', `${at}.id`, 'a section needs an id');
  return hasText(id) ? id : null;
}

/** @param {unknown} sections @param {AddFinding} add @returns {Map<string, string | null>} slot to section id */
function checkGlobalSections(sections, add) {
  const ids = new Map();
  if (sections === undefined) return ids;
  if (!isPlainObject(sections)) return add('global-sections', 'globalSections', 'globalSections is an object'), ids;
  // Header, footer, then any other name in code-unit order: the same site always reports in the same order.
  for (const key of [...GLOBAL_SLOTS, ...Object.keys(sections).sort()]) {
    if (!Object.hasOwn(sections, key) || ids.has(key)) continue;
    if (!GLOBAL_SLOTS.includes(/** @type {GlobalSlot} */ (key))) {
      add('global-slot', `globalSections.${key}`, 'a global section is the header or the footer');
    } else ids.set(key, checkSection(sections[key], `globalSections.${key}`, add));
  }
  return ids;
}

/** @param {Record<string, unknown>} page @param {string} at @param {Map<string, string | null>} globals
 * @param {AddFinding} add */
function checkPageSections(page, at, globals, add) {
  let shown = [...globals.keys()];
  if (page.globals !== undefined) {
    if (!Array.isArray(page.globals)) add('globals', `${at}.globals`, 'globals is a list of global section names');
    else {
      shown = [];
      for (const [i, slot] of page.globals.entries()) {
        if (!globals.has(slot)) add('global-ref', `${at}.globals.${i}`, 'the site has no global section so named');
        else if (shown.includes(slot)) add('global-ref', `${at}.globals.${i}`, 'a page names a global section once');
        else shown.push(slot);
      }
    }
  }
  const ids = new Set();
  for (const slot of shown) {
    const id = globals.get(slot);
    if (!id) continue;
    // The header and footer are drawn on one page, so they cannot share an id either.
    if (ids.has(id)) add('section-id', `${at}.globals`, `the ${slot} this page shows has the header's section id`);
    ids.add(id);
  }
  if (page.sections === undefined) return;
  if (!Array.isArray(page.sections)) return add('sections', `${at}.sections`, 'sections is a list');
  for (const [i, section] of page.sections.entries()) {
    const id = checkSection(section, `${at}.sections.${i}`, add);
    if (id === null) continue;
    // A reader's page holds every section it shows, so two of them cannot share an id (or a link target).
    if (ids.has(id)) add('section-id', `${at}.sections.${i}.id`, 'each section a page shows has its own id');
    ids.add(id);
  }
}

/** A real day, and a real instant when it has a time. @param {unknown} value */
function isLastmod(value) {
  const m = typeof value === 'string' ? LASTMOD.exec(value) : null;
  if (!m) return false;
  const [y, mo, d] = m.slice(1, 4).map(Number);
  const day = new Date(Date.UTC(2000, mo - 1, d));
  day.setUTCFullYear(y);
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d && Number.isFinite(Date.parse(m[0]));
}

/** @param {unknown} pages @param {Map<string, string | null>} globals @param {AddFinding} add
 * @returns {Set<string>} the page paths */
function checkPages(pages, globals, add) {
  const paths = new Set(), ids = new Set();
  if (!Array.isArray(pages) || !pages.length) return add('pages', 'pages', 'a site needs at least one page'), paths;
  for (const [index, page] of pages.entries()) {
    const at = `pages.${index}`;
    if (!isPlainObject(page)) {
      add('page', at, 'a page is an object');
      continue;
    }
    if (!hasText(page.id)) add('page-id', `${at}.id`, 'a page needs an id');
    else if (ids.has(page.id)) add('duplicate-page-id', `${at}.id`, 'each page has its own id');
    else ids.add(page.id);
    const path = sitePath(page.path);
    if (!path) add('page-path', `${at}.path`, 'a page path starts with one / and has no query, fragment or space');
    else if (path === SITEMAP_PATH) add('reserved-path', `${at}.path`, `${SITEMAP_PATH} is the sitemap`);
    else if (paths.has(path)) add('duplicate-path', `${at}.path`, 'page paths must be unique');
    else paths.add(path);
    if (!hasText(page.title)) add('page-title', `${at}.title`, 'a page needs a title');
    for (const key of ['draft', 'noindex']) {
      if (page[key] !== undefined && typeof page[key] !== 'boolean') {
        add(key, `${at}.${key}`, `${key} is true or false`);
      }
    }
    if (page.lastmod !== undefined && !isLastmod(page.lastmod)) {
      add('lastmod', `${at}.lastmod`, 'lastmod is a W3C date, such as 2026-12-16 or 2026-12-16T09:30:00Z');
    }
    checkPageSections(page, at, globals, add);
  }
  return paths;
}

/**
 * `value` read once as JSON data, with every way it breaks the site type in a stable order. `site` is a copy, and
 * null unless there are no findings: getters never run, and a host routes the copy, never the value it was given.
 * @param {unknown} value @returns {{ site: Site | null, findings: Finding[] }}
 */
export function readSite(value) {
  let site;
  try {
    if (!isPlainObject(value)) return { site: null, findings: [{ ...NOT_A_SITE }] };
    site = copyData(value, '', (path, message) => { throw new SiteData(path.slice(1), message); });
  } catch (error) {
    const { path = '', message = 'a site is JSON data' } = RAISED.delete(error) ? error : {};
    return { site: null, findings: [{ code: 'site-data', path, message: `a site is JSON data: ${message}` }] };
  }
  const findings = siteFindings(site);
  return { site: findings.length ? null : site, findings };
}

/** Every way `site` breaks the site type, in a stable order. An empty list means it holds. Never throws.
 * @param {unknown} site @returns {Finding[]} */
export const validateSite = (site) => readSite(site).findings;

const NOT_A_SITE = Object.freeze({ code: 'site', path: '', message: 'a site is a plain object' });

// Told apart by identity, never by instanceof: a proxy trap can throw a revoked proxy, which makes instanceof throw.
// Each is taken out as it is caught, so it is recognised once, in the read that raised it.
const RAISED = new WeakSet();

class SiteData extends Error {
  /** @param {string} path @param {string} message */
  constructor(path, message) { super(message); this.path = path; RAISED.add(this); }
}

/** @param {Record<string, unknown>} site plain JSON data @returns {Finding[]} */
function siteFindings(site) {
  /** @type {Finding[]} */
  const findings = [];
  /** @type {AddFinding} */
  const add = (code, path, message) => { findings.push({ code, path, message }); };
  if (site.type !== 'site') add('site-type', 'type', 'type is "site"');
  if (!hasText(site.id)) add('site-id', 'id', 'a site needs an id');
  const origin = siteOrigin(site.baseUrl);
  if (!origin) add('base-url', 'baseUrl', 'baseUrl is an HTTPS origin without a trailing slash');
  const globals = checkGlobalSections(site.globalSections, add);
  const paths = checkPages(site.pages, globals, add);
  checkRedirects(site.redirects, origin ?? ORIGIN, paths, add);
  return findings;
}
