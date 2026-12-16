// Paths and URLs on a site (src/model/site.js): a page's or redirect's path, the site's origin, a redirect's target.
// Pure: each answers null for a value it refuses, never throws.

export const SITEMAP_PATH = '/sitemap.xml';
// Whitespace, backslashes and control characters: none is in a path a site stores or a header carries.
const UNSAFE = /[\s\\\p{Cc}]/u;
/** The origin a path is read against when the site's own is unknown. */
export const ORIGIN = 'https://site.invalid';

/**
 * The normalized pathname a stored path names: it starts with one `/` and has no query, fragment, space, backslash
 * or control character. Dot segments resolve (`/a/../b` is `/b`); case and a trailing slash count. Else null.
 * @param {unknown} value @returns {string | null}
 */
export function sitePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[?#]/.test(value)
    || UNSAFE.test(value)) return null;
  const path = URL.parse(value, ORIGIN)?.pathname;
  // `/a/..//host` resolves to `//host`, which a browser and the URL parser read as another site.
  return path && !path.startsWith('//') ? path : null;
}

/** A request's pathname, its query and fragment dropped, or null when it is not a site path. @param {unknown} value */
export const requestPath = (value) => typeof value === 'string' ? sitePath(value.split(/[?#]/, 1)[0]) : null;

/** The site's origin, or null unless `value` is exactly an HTTPS origin. @param {unknown} value */
export function siteOrigin(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^/@?#\\\s]+$/u.test(value) || UNSAFE.test(value)) return null;
  const url = URL.parse(value);
  return url && url.origin === value.toLowerCase() ? url.origin : null;
}

/**
 * Where a redirect leads, or null: a root-relative path or an HTTP(S) URL with no space, backslash or control
 * character. `local` is its normalized pathname when it stays on the site (`origin`).
 * @param {unknown} value @param {string} origin @returns {{ url: URL, local: string | null } | null}
 */
export function redirectTarget(value, origin) {
  if (typeof value !== 'string' || UNSAFE.test(value)) return null;
  const relative = value.startsWith('/') && !value.startsWith('//');
  if (!relative && !/^https?:\/\/[^/]/i.test(value)) return null;
  const url = URL.parse(value, origin);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
  const local = relative || url.origin === origin ? url.pathname : null;
  // A path on the site that resolves to `//host` would be written as a Location to another site.
  return local?.startsWith('//') ? null : { url, local };
}
