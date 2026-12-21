// Paths and URLs on a site (src/model/site.js): a page's or redirect's path, the site's origin, a redirect's target.
// Pure: each answers null for a value it refuses, never throws. A value is read by its type only: an object or proxy
// is never coerced, so no getter, trap or toString runs. Every built-in a value passes through is taken at module
// load, so a page that later replaces a RegExp, String or URL member, or the global URL, changes no answer: no
// regular expression's test or split is reached, and a URL's parts are read through the getters taken at load.

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor;
// A sandbox with no URL (the embed packager) loads this module too: there, nothing is taken and every answer is null.
const SavedURL = typeof URL === 'function' ? URL : undefined;
const parseURL = SavedURL === undefined ? undefined : SavedURL.parse;
const exec = RegExp.prototype.exec, slice = String.prototype.slice;
const startsWith = String.prototype.startsWith, lowerCase = String.prototype.toLowerCase;
/** The getter URL.prototype has for `key`, as it was at load. @param {'pathname' | 'origin' | 'protocol'} key */
const urlGetter = (key) => /** @type {(this: URL) => string} */ (SavedURL === undefined ? undefined
  : describe(SavedURL.prototype, key)?.get);
const urlPathname = urlGetter('pathname'), urlOrigin = urlGetter('origin'), urlProtocol = urlGetter('protocol');

export const SITEMAP_PATH = '/sitemap.xml';
// Whitespace, backslashes and control characters: none is in a path a site stores or a header carries.
const UNSAFE = /[\s\\\p{Cc}]/u;
const QUERY = /[?#]/;
const HTTPS_ORIGIN = /^https:\/\/[^/@?#\\\s]+$/u;
const HTTP_URL = /^https?:\/\/[^/]/i;
/** The origin a path is read against when the site's own is unknown. */
export const ORIGIN = 'https://site.invalid';

/** Whether `pattern` matches `text`. @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {string} start @returns {boolean} */
const opens = (text, start) => apply(startsWith, text, [start]);
/** The URL `value` names read against `base`, or null. @param {string} value @param {string} [base]
 * @returns {URL | null} */
const parse = (value, base) => (typeof parseURL !== 'function' ? null
  : apply(parseURL, SavedURL, base === undefined ? [value] : [value, base]));
/** @param {URL} url @returns {string} */
const pathnameOf = (url) => apply(urlPathname, url, []);
/** @param {URL} url @returns {string} */
const originOf = (url) => apply(urlOrigin, url, []);

/**
 * The normalized pathname a stored path names: it starts with one `/` and has no query, fragment, space, backslash
 * or control character. Dot segments resolve (`/a/../b` is `/b`); case and a trailing slash count. Else null.
 * @param {unknown} value @returns {string | null}
 */
export function sitePath(value) {
  if (typeof value !== 'string' || !opens(value, '/') || opens(value, '//') || matches(QUERY, value)
    || matches(UNSAFE, value)) return null;
  const url = parse(value, ORIGIN);
  const path = url === null ? undefined : pathnameOf(url);
  // `/a/..//host` resolves to `//host`, which a browser and the URL parser read as another site.
  return path && !opens(path, '//') ? path : null;
}

/** A request's pathname, its query and fragment dropped, or null when it is not a site path. @param {unknown} value */
export function requestPath(value) {
  if (typeof value !== 'string') return null;
  const mark = apply(exec, QUERY, [value]);
  return sitePath(mark === null ? value : apply(slice, value, [0, mark.index]));
}

/** The site's origin, or null unless `value` is exactly an HTTPS origin. @param {unknown} value */
export function siteOrigin(value) {
  if (typeof value !== 'string' || !matches(HTTPS_ORIGIN, value) || matches(UNSAFE, value)) return null;
  const url = parse(value);
  if (url === null) return null;
  const origin = originOf(url);
  return origin === apply(lowerCase, value, []) ? origin : null;
}

/**
 * Where a redirect leads, or null: a root-relative path or an HTTP(S) URL with no space, backslash or control
 * character. `local` is its normalized pathname when it stays on the site (`origin`). An `origin` that is not a
 * string names no base the URL parser reads, so it is never coerced and no redirect is read against it.
 * @param {unknown} value @param {string} origin @returns {{ url: URL, local: string | null } | null}
 */
export function redirectTarget(value, origin) {
  if (typeof value !== 'string' || matches(UNSAFE, value)) return null;
  if (origin !== undefined && typeof origin !== 'string') return null;
  const relative = opens(value, '/') && !opens(value, '//');
  if (!relative && !matches(HTTP_URL, value)) return null;
  const url = parse(value, origin);
  if (url === null) return null;
  const protocol = apply(urlProtocol, url, []);
  if (protocol !== 'https:' && protocol !== 'http:') return null;
  const local = relative || originOf(url) === origin ? pathnameOf(url) : null;
  // A path on the site that resolves to `//host` would be written as a Location to another site.
  return local !== null && opens(local, '//') ? null : { url, local };
}
