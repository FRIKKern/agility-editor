// The site type (M4): pages at paths, the header and footer sections pages share, and redirects. Pure: findings,
// never throws. src/core/site-route.js answers requests over a valid site; src/model/sitemap.js lists its pages.
// Paths and URLs are read by site-paths.js, redirects by site-redirects.js.
// Values are read once, as own data, through built-ins taken at load (site-read.js, site-copy.js): a getter, a proxy
// trap, a key planted on a prototype or a replaced built-in changes no finding and no page part, and throws nothing.
import { copySite as copyData } from './site-copy.js';
import { validateSection } from './place.js';
import { checkRedirects } from './site-redirects.js';
import { ORIGIN, sitePath, SITEMAP_PATH, siteOrigin } from './site-paths.js';
import {
  checkFlags, denseLength, freeze, hasText, holds, isPlainObject, makeSet, makeWeakSet, own, owns, push, put, readList,
  keyed, slot, sortedKeys, spreadable,
} from './site-read.js';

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
export const GLOBAL_SLOTS = /** @type {readonly GlobalSlot[]} */ (freeze(['header', 'footer']));

/** @param {unknown} slot @returns {slot is GlobalSlot} */
const isSlot = (slot) => slot === 'header' || slot === 'footer';

/** The global sections the site has, by slot, each read once. @param {unknown} site */
function readGlobals(site) {
  const all = own(site, 'globalSections');
  const found = /** @type {Partial<Record<GlobalSlot, Section>>} */ (/** @type {unknown} */ ({ __proto__: null }));
  for (let i = 0; i < GLOBAL_SLOTS.length; i++) {
    const read = slot(all, GLOBAL_SLOTS[i]);
    if (read !== undefined) put(found, GLOBAL_SLOTS[i], read.value);
  }
  return found;
}

/** The slots `page` shows of those `found`, in drawing order. @param {object} found @param {unknown} page */
function shownSlots(found, page) {
  // Each slot is checked against one snapshot of the list, so a trap cannot answer one slot and then the other.
  const asked = readList(own(page, 'globals'));
  /** @type {GlobalSlot[]} */ const slots = [];
  for (let i = 0; i < GLOBAL_SLOTS.length; i++) {
    const name = GLOBAL_SLOTS[i];
    if (owns(found, name) && (asked === null || holds(asked, asked.length, name))) push(slots, name);
  }
  return slots;
}

/** The global sections `page` shows, by slot, in drawing order. @param {Site} site @param {SitePage} page */
export const pageGlobals = (site, page) => shownSlots(readGlobals(site), page);

/** @param {unknown} page @returns {PagePart[]} */
function mainParts(page) {
  /** @type {PagePart[]} */ const parts = [];
  const sections = own(page, 'sections'), length = denseLength(sections);
  for (let i = 0; i < length; i++) push(parts, { slot: 'main', section: /** @type {Section} */ (own(sections, i)) });
  return parts;
}

/**
 * The page as a reader gets it: its header, its own sections, then its footer.
 * @param {Site} site @param {SitePage} page @returns {PagePart[]}
 */
export function composePage(site, page) {
  const found = readGlobals(site), slots = shownSlots(found, page);
  /** @param {GlobalSlot} slot @returns {Iterable<PagePart>} */
  const shared = (slot) => spreadable(holds(slots, slots.length, slot)
    ? [{ slot, section: /** @type {Section} */ (found[slot]) }] : []);
  const own = spreadable(mainParts(page));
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
  for (let i = 0; i < findings.length; i++) {
    const path = findings[i].path;
    add(findings[i].code, path ? `${at}.${path}` : at, findings[i].message);
  }
  const id = isPlainObject(section) ? own(section, 'id') : undefined;
  if (findings.length === 0 && !hasText(id)) add('section-id', `${at}.id`, 'a section needs an id');
  return hasText(id) ? id : null;
}

/** @param {unknown} sections @param {AddFinding} add */
function checkGlobalSections(sections, add) {
  const ids = /** @type {Partial<Record<GlobalSlot, string | null>>} */ (/** @type {unknown} */ ({ __proto__: null }));
  const globals = keyed(ids, isSlot);
  if (sections === undefined) return globals;
  if (!isPlainObject(sections)) {
    return add('global-sections', 'globalSections', 'globalSections is an object'), globals;
  }
  // Header, footer, then any other name in code-unit order: the same site always reports in the same order.
  const keys = sortedKeys(sections);
  for (let i = 0; i < GLOBAL_SLOTS.length; i++) {
    const name = GLOBAL_SLOTS[i], read = slot(sections, name);
    if (read !== undefined) put(ids, name, checkSection(read.value, `globalSections.${name}`, add));
  }
  for (let i = 0; i < keys.length; i++) {
    if (isSlot(keys[i])) continue;
    add('global-slot', `globalSections.${keys[i]}`, 'a global section is the header or the footer');
  }
  return globals;
}

/** @typedef {ReturnType<typeof checkGlobalSections>} GlobalIds the slots a site has, and their ids */
/** @param {Record<string, unknown>} page @param {string} at @param {GlobalIds} globals @param {AddFinding} add */
function checkPageSections(page, at, globals, add) {
  /** @type {GlobalSlot[]} */ let shown = [];
  for (let i = 0; i < GLOBAL_SLOTS.length; i++) if (globals.has(GLOBAL_SLOTS[i])) push(shown, GLOBAL_SLOTS[i]);
  const asked = own(page, 'globals');
  if (asked !== undefined) {
    const length = denseLength(asked);
    if (length < 0) add('globals', `${at}.globals`, 'globals is a list of global section names');
    else {
      shown = [];
      for (let i = 0; i < length; i++) {
        const slot = own(asked, i);
        if (!globals.has(slot)) add('global-ref', `${at}.globals.${i}`, 'the site has no global section so named');
        else if (holds(shown, shown.length, slot)) {
          add('global-ref', `${at}.globals.${i}`, 'a page names a global section once');
        } else push(shown, slot);
      }
    }
  }
  const ids = makeSet();
  for (let i = 0; i < shown.length; i++) {
    const id = globals.id(shown[i]);
    if (!id) continue;
    // The header and footer are drawn on one page, so they cannot share an id either.
    if (ids.has(id)) add('section-id', `${at}.globals`, `the ${shown[i]} this page shows has the header's section id`);
    ids.add(id);
  }
  const sections = own(page, 'sections');
  if (sections === undefined) return;
  const length = denseLength(sections);
  if (length < 0) return add('sections', `${at}.sections`, 'sections is a list');
  for (let i = 0; i < length; i++) {
    const id = checkSection(own(sections, i), `${at}.sections.${i}`, add);
    if (id === null) continue;
    // A reader's page holds every section it shows, so two of them cannot share an id (or a link target).
    if (ids.has(id)) add('section-id', `${at}.sections.${i}.id`, 'each section a page shows has its own id');
    ids.add(id);
  }
}

/** @param {unknown} pages @param {GlobalIds} globals @param {AddFinding} add @returns {Set<string>} the page paths */
function checkPages(pages, globals, add) {
  const paths = makeSet(), ids = makeSet(), length = denseLength(pages);
  if (length < 1) return add('pages', 'pages', 'a site needs at least one page'), paths.set;
  for (let index = 0; index < length; index++) {
    const at = `pages.${index}`, page = own(pages, index);
    if (!isPlainObject(page)) {
      add('page', at, 'a page is an object');
      continue;
    }
    const id = own(page, 'id');
    if (!hasText(id)) add('page-id', `${at}.id`, 'a page needs an id');
    else if (ids.has(id)) add('duplicate-page-id', `${at}.id`, 'each page has its own id');
    else ids.add(id);
    const path = sitePath(own(page, 'path'));
    if (!path) add('page-path', `${at}.path`, 'a page path starts with one / and has no query, fragment or space');
    else if (path === SITEMAP_PATH) add('reserved-path', `${at}.path`, `${SITEMAP_PATH} is the sitemap`);
    else if (paths.has(path)) add('duplicate-path', `${at}.path`, 'page paths must be unique');
    else paths.add(path);
    if (!hasText(own(page, 'title'))) add('page-title', `${at}.title`, 'a page needs a title');
    checkFlags(page, at, add);
    checkPageSections(page, at, globals, add);
  }
  return paths.set;
}

/**
 * `value` read once as JSON data, with every way it breaks the site type in a stable order. `site` is a copy, and
 * null unless there are no findings: getters never run, and a host routes the copy, never the value it was given.
 * @param {unknown} value @returns {{ site: Site | null, findings: Finding[] }}
 */
export function readSite(value) {
  let site;
  try {
    if (!isPlainObject(value, true)) return { site: null, findings: [{ code: 'site', path: '', message: NOT_A_SITE }] };
    site = copyData(value, '', (path, message) => { throw new SiteData(path.slice(1), message); });
  } catch (error) {
    const ours = RAISED.delete(error), path = ours ? own(error, 'path') : '';
    const message = ours ? own(error, 'message') : 'a site is JSON data';
    return { site: null, findings: [{ code: 'site-data', path: typeof path === 'string' ? path : '',
      message: `a site is JSON data: ${typeof message === 'string' ? message : 'a site is JSON data'}` }] };
  }
  const findings = siteFindings(site);
  return { site: findings.length ? null : /** @type {Site} */ (site), findings };
}

/** Every way `site` breaks the site type, in a stable order. An empty list means it holds. Never throws.
 * @param {unknown} site @returns {Finding[]} */
export const validateSite = (site) => readSite(site).findings;

const NOT_A_SITE = 'a site is a plain object';

// Told apart by identity, never by instanceof: a proxy trap can throw a revoked proxy, which makes instanceof throw.
// Each is taken out as it is caught, so it is recognised once, in the read that raised it.
const RAISED = makeWeakSet(), SavedError = Error;

/** An error naming where the data broke, with an own `path`, so no setter planted on a prototype runs. */
class SiteData extends SavedError {
  /** @param {string} path @param {string} message */
  constructor(path, message) {
    super(message);
    put(this, 'path', path);
    RAISED.add(this);
  }
}

/** @param {unknown} site plain JSON data @returns {Finding[]} */
function siteFindings(site) {
  /** @type {Finding[]} */
  const findings = [];
  /** @type {AddFinding} */
  const add = (code, path, message) => { push(findings, { code, path, message }); };
  if (own(site, 'type') !== 'site') add('site-type', 'type', 'type is "site"');
  if (!hasText(own(site, 'id'))) add('site-id', 'id', 'a site needs an id');
  const origin = siteOrigin(own(site, 'baseUrl'));
  if (!origin) add('base-url', 'baseUrl', 'baseUrl is an HTTPS origin without a trailing slash');
  const globals = checkGlobalSections(own(site, 'globalSections'), add);
  const paths = checkPages(own(site, 'pages'), globals, add);
  checkRedirects(own(site, 'redirects'), origin ?? ORIGIN, paths, add);
  return findings;
}
