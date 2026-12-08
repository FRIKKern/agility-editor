import { validateSection } from './place.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').Section} Section */
/** @typedef {(code: string, path: string, message: string) => void} AddFinding */
/** @typedef {{ id: string, path: string, title: string, noindex?: boolean, sections?: Section[], lastmod?: string }}
 * SitePage */
/** @typedef {{ from: string, to: string, status: 301 | 302 | 308 }} Redirect */
/** @typedef {{ hit: true, to: string, status: Redirect['status'] } | { hit: false }} RedirectResult */
/**
 * @typedef {object} Site
 * @property {'site'} type
 * @property {string} id
 * @property {string} baseUrl
 * @property {SitePage[]} pages
 * @property {{ header?: Section, footer?: Section }} [globalSections]
 * @property {Redirect[]} redirects
 */

const CONTROL = /\p{Cc}/u;
const NON_XML = /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {unknown} value @returns {value is string} */
function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** @param {unknown} value */
function parseOrigin(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^/@?#\\\s]+$/u.test(value) || CONTROL.test(value)) return null;
  return URL.parse(value);
}

/** @param {unknown} value @param {string} origin */
function route(value, origin) {
  if (typeof value !== 'string') return null;
  const [path] = value.split(/[?#]/, 1);
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\s]/u.test(path) || CONTROL.test(path)) return null;
  return URL.parse(path, origin);
}

/** @param {unknown} section @param {string} path @param {AddFinding} add */
function checkSection(section, path, add) {
  let findings;
  try {
    findings = validateSection(section);
  } catch {
    add('section', path, 'a section needs well-formed blocks and layout');
    return;
  }
  for (const finding of findings) {
    add(finding.code, finding.path ? `${path}.${finding.path}` : path, finding.message);
  }
}

/** @param {unknown} pages @param {string} origin @param {AddFinding} add */
function checkPages(pages, origin, add) {
  if (!Array.isArray(pages) || pages.length === 0) return add('pages', 'pages', 'a site needs at least one page');
  const paths = new Set();
  for (const [index, page] of pages.entries()) {
    const at = `pages.${index}`;
    if (!isPlainObject(page)) {
      add('page', at, 'a page is an object');
      continue;
    }
    if (!hasText(page.id)) add('page-id', `${at}.id`, 'a page needs an id');
    const url = typeof page.path === 'string' && !/[?#]|\/\//u.test(page.path) && route(page.path, origin);
    if (!url) {
      add('page-path', `${at}.path`, 'a page path starts with / and omits queries, fragments, spaces and //');
    }
    else if (paths.has(url.pathname)) add('duplicate-path', `${at}.path`, 'page paths must be unique');
    else paths.add(url.pathname);
    if (!hasText(page.title)) add('page-title', `${at}.title`, 'a page needs a title');
    if (page.noindex !== undefined && typeof page.noindex !== 'boolean') {
      add('noindex', `${at}.noindex`, 'noindex is true or false');
    }
    if (page.lastmod !== undefined && (!hasText(page.lastmod) || NON_XML.test(page.lastmod))) {
      add('lastmod', `${at}.lastmod`, 'lastmod is nonempty XML text');
    }
    if (page.sections === undefined) continue;
    if (!Array.isArray(page.sections)) add('sections', `${at}.sections`, 'sections is a list');
    else for (const [i, section] of page.sections.entries()) checkSection(section, `${at}.sections.${i}`, add);
  }
}

/** @param {unknown} sections @param {AddFinding} add */
function checkGlobalSections(sections, add) {
  if (sections === undefined) return;
  if (!isPlainObject(sections)) return add('global-sections', 'globalSections', 'globalSections is an object');
  for (const key of ['header', 'footer']) {
    if (Object.hasOwn(sections, key)) checkSection(sections[key], `globalSections.${key}`, add);
  }
}

/** @param {unknown} value @param {string | URL} base */
function redirectTarget(value, base) {
  if (!hasText(value) || CONTROL.test(value)) return null;
  const url = URL.parse(value, base);
  return url?.protocol === 'https:' || url?.protocol === 'http:' ? url : null;
}

/** @param {unknown} redirects @param {string} origin @param {AddFinding} add */
function checkRedirects(redirects, origin, add) {
  if (!Array.isArray(redirects)) return add('redirects', 'redirects', 'redirects is a list');
  const sources = new Set();
  const local = [];
  for (const [index, redirect] of redirects.entries()) {
    const at = `redirects.${index}`;
    if (!isPlainObject(redirect)) {
      add('redirect', at, 'a redirect is an object');
      continue;
    }
    const from = route(redirect.from, origin);
    if (!from) add('redirect-from', `${at}.from`, 'a redirect source starts with /');
    else if (sources.has(from.pathname)) add('duplicate-from', `${at}.from`, 'redirect sources must be unique');
    else sources.add(from.pathname);

    const to = redirectTarget(redirect.to, from ?? origin);
    if (!to) add('redirect-to', `${at}.to`, 'a redirect needs an HTTP or HTTPS destination without control characters');
    if (redirect.status !== 301 && redirect.status !== 302 && redirect.status !== 308) {
      add('redirect-status', `${at}.status`, 'redirect status is 301, 302 or 308');
    }
    if (from && to?.origin === origin) local.push({ source: from.pathname, target: to.pathname, path: `${at}.to` });
  }

  // Every chain or cycle has an edge that points to another redirect source.
  for (const { source, target, path } of local) {
    if (source === target) add('redirect-self', path, 'a redirect cannot target its own path');
    else if (sources.has(target)) add('redirect-chain', path, 'a redirect cannot target another redirect source');
  }
}

/** @param {unknown} site @returns {Finding[]} */
export function validateSite(site) {
  if (!isPlainObject(site)) return [{ code: 'site', path: '', message: 'a site is a plain object' }];
  /** @type {Finding[]} */
  const findings = [];
  /** @type {AddFinding} */
  const add = (code, path, message) => { findings.push({ code, path, message }); };

  if (site.type !== 'site') add('site-type', 'type', 'type is "site"');
  if (!hasText(site.id)) add('site-id', 'id', 'a site needs an id');
  const base = parseOrigin(site.baseUrl);
  if (!base) add('base-url', 'baseUrl', 'baseUrl is an HTTPS origin without a trailing slash');
  const origin = base?.origin ?? 'https://site.invalid';
  checkPages(site.pages, origin, add);
  checkGlobalSections(site.globalSections, add);
  checkRedirects(site.redirects, origin, add);
  return findings;
}

/**
 * Look up a redirect in a validated site. Ignore query and fragment, and keep the stored destination as written.
 * @param {Site} site @param {string} requestPath @returns {RedirectResult}
 */
export function resolveRedirect(site, requestPath) {
  const request = route(requestPath, site.baseUrl);
  if (!request) return { hit: false };
  const redirect = site.redirects.find(({ from }) => route(from, site.baseUrl)?.pathname === request.pathname);
  return redirect ? { hit: true, to: redirect.to, status: redirect.status } : { hit: false };
}

const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

/** @param {string} value */
function escapeXml(value) {
  return value.replace(/[&<>"']/g, (character) => XML_ENTITIES[character]);
}

/** @param {unknown} site @returns {string} */
export function buildSitemap(site) {
  const [finding] = validateSite(site);
  if (finding) throw new Error(finding.message, { cause: finding });
  const { baseUrl, pages } = /** @type {Site} */ (site);
  const entries = pages.filter(({ noindex }) => noindex !== true)
    .map(({ path, lastmod }) => ({ url: new URL(path, baseUrl), lastmod }))
    .sort(({ url: a }, { url: b }) => a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0);

  const urls = entries.map(({ url, lastmod }) => {
    const modified = lastmod === undefined ? '' : `<lastmod>${escapeXml(lastmod)}</lastmod>`;
    return `  <url><loc>${escapeXml(url.href)}</loc>${modified}</url>`;
  });
  return ['<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>'].join('\n');
}
