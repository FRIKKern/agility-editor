// A site's redirects (site.js): sources, destinations and statuses, and the chains and loops a reader would follow.
// Redirects are read as own data, once: no getter or proxy trap runs, no prototype supplies a redirect or a field,
// and what a trap makes unreadable is a finding, never a throw.
import { isList, ownLength } from './own-data.js';
import { redirectTarget, sitePath, SITEMAP_PATH } from './site-paths.js';

/** @typedef {(code: string, path: string, message: string) => void} AddFinding */

export const REDIRECT_STATUSES = Object.freeze([301, 302, 307, 308]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** The own data value at `key`, or undefined: a missing key, an accessor and a trap that throws all read as nothing.
 * @param {unknown} value @param {string} key */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

const INDEX = /^(?:0|[1-9]\d*)$/;

/** A dense list's own length, or -1. The length is checked before any arithmetic, and the own keys must be exactly
 * `length` and each index below it, once, so a hole, a stray key or a huge sparse list is refused in O(n).
 * @param {unknown} list */
export function denseLength(list) {
  const length = ownLength(list);
  if (length < 0) return -1;
  try {
    const keys = Reflect.ownKeys(/** @type {object} */ (list));
    if (keys.length !== length + 1) return -1;
    const seen = new Set();
    for (let at = 0; at < keys.length; at++) {
      const key = keys[at];
      if (typeof key !== 'string' || seen.has(key)) return -1;
      if (key !== 'length' && (!INDEX.test(key) || Number(key) >= length)) return -1;
      seen.add(key);
    }
    return length;
  } catch {
    return -1;
  }
}

/** @param {unknown} redirects @param {string} origin @param {Set<string>} pagePaths @param {AddFinding} add */
export function checkRedirects(redirects, origin, pagePaths, add) {
  if (redirects === undefined) return;
  const length = denseLength(redirects);
  if (length < 0) return add('redirects', 'redirects', 'redirects is a list');
  /** @type {Map<string, { local: string | null, at: string }>} */
  const edges = new Map();
  for (let index = 0; index < length; index++) {
    const at = `redirects.${index}`;
    const redirect = own(redirects, String(index));
    if (!isRecord(redirect)) {
      add('redirect', at, 'a redirect is an object');
      continue;
    }
    const from = sitePath(own(redirect, 'from'));
    const to = redirectTarget(own(redirect, 'to'), origin);
    const status = own(redirect, 'status');
    if (!from) add('redirect-from', `${at}.from`, 'a redirect source starts with one / and has no query or fragment');
    else if (from === SITEMAP_PATH) add('reserved-path', `${at}.from`, `${SITEMAP_PATH} is the sitemap`);
    else if (edges.has(from)) add('duplicate-from', `${at}.from`, 'redirect sources must be unique');
    else if (pagePaths.has(from)) add('redirect-shadows-page', `${at}.from`, 'a redirect source hides a page there');
    if (!to) add('redirect-to', `${at}.to`, 'a redirect leads to a /path or an HTTP(S) URL with no space or control');
    if (typeof status !== 'number' || !REDIRECT_STATUSES.includes(/** @type {any} */ (status))) {
      add('redirect-status', `${at}.status`, 'redirect status is 301, 302, 307 or 308');
    }
    if (from && !edges.has(from)) edges.set(from, { local: to?.local ?? null, at: `${at}.to` });
  }
  // A reader follows one redirect to a page: one that leads to another source is a chain, or a loop when it returns.
  for (const [from, { local, at }] of edges) {
    if (local === null || !edges.has(local)) continue;
    const seen = new Set([from]);
    let next = /** @type {string | null} */ (local);
    while (next !== null && edges.has(next) && !seen.has(next)) {
      seen.add(next);
      next = /** @type {{ local: string | null }} */ (edges.get(next)).local;
    }
    if (next === from) add('redirect-loop', at, 'a redirect leads back to its own source');
    else add('redirect-chain', at, 'a redirect leads to another redirect; point it at where that one ends');
  }
}
