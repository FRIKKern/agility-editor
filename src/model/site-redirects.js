// A site's redirects (site.js): sources, destinations and statuses, and the chains and loops a reader would follow.
// Redirects are read as own data, once: no getter or proxy trap runs, no prototype supplies a redirect or a field,
// and what a trap makes unreadable is a finding, never a throw.
import { redirectTarget, sitePath, SITEMAP_PATH } from './site-paths.js';

// Built-ins are taken when the module loads, so a later change to a global or a prototype cannot swap one.
const { defineProperty, getOwnPropertyDescriptor, hasOwn, freeze } = Object;
const { apply, ownKeys } = Reflect;
const { isArray } = Array;
const { isSafeInteger } = Number;
const SafeSet = Set, SafeMap = Map, toNumber = Number, toText = String;
const { has: setHas, add: setAdd } = Set.prototype;
const { has: mapHas, get: mapGet, set: mapSet } = Map.prototype;

/** A data property descriptor with no prototype, so no `get` or `set` on Object.prototype is read.
 * @param {unknown} value */
export const dataEntry = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** @typedef {(code: string, path: string, message: string) => void} AddFinding */

export const REDIRECT_STATUSES = freeze([301, 302, 307, 308]);

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** The own data value at `key`, or undefined: a missing key, an accessor and a trap that throws all read as nothing.
 * @param {unknown} value @param {string} key */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = getOwnPropertyDescriptor(value, key);
    return entry && hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** Whether `key` is a canonical array index below `length`, with no RegExp.
 * @param {string} key @param {number} length */
function isIndexBelow(key, length) {
  const index = toNumber(key);
  return isSafeInteger(index) && index >= 0 && index < length && toText(index) === key;
}

/** A dense list's own length, or -1. The length is checked before any arithmetic, and the own keys must be exactly
 * `length` and each index below it, once, so a hole, a stray key or a huge sparse list is refused in O(n).
 * @param {unknown} list */
export function denseLength(list) {
  try {
    if (!isArray(list)) return -1;
    const entry = getOwnPropertyDescriptor(list, 'length');
    const length = entry && hasOwn(entry, 'value') ? entry.value : -1;
    if (!isSafeInteger(length) || length < 0 || length > 0xffffffff) return -1;
    const keys = ownKeys(/** @type {object} */ (list));
    if (keys.length !== length + 1) return -1;
    const seen = new SafeSet();
    for (let at = 0; at < keys.length; at++) {
      const key = keys[at];
      if (typeof key !== 'string' || apply(setHas, seen, [key])) return -1;
      if (key !== 'length' && !isIndexBelow(key, length)) return -1;
      apply(setAdd, seen, [key]);
    }
    return length;
  } catch {
    return -1;
  }
}

/** @param {unknown} status */
function isStatus(status) {
  for (let at = 0; at < REDIRECT_STATUSES.length; at++) if (REDIRECT_STATUSES[at] === status) return true;
  return false;
}

/** @param {unknown} redirects @param {string} origin @param {Set<string>} pagePaths @param {AddFinding} add */
export function checkRedirects(redirects, origin, pagePaths, add) {
  if (redirects === undefined) return;
  const length = denseLength(redirects);
  if (length < 0) return add('redirects', 'redirects', 'redirects is a list');
  // Each source's edge, behind own methods that call the Map built-ins taken at load, never Map.prototype now.
  /** @typedef {{ local: string | null, at: string }} Edge */
  const map = new SafeMap();
  const edges = freeze({
    __proto__: null,
    has: (/** @type {string} */ key) => /** @type {boolean} */ (apply(mapHas, map, [key])),
    get: (/** @type {string} */ key) => /** @type {Edge} */ (apply(mapGet, map, [key])),
    set: (/** @type {string} */ key, /** @type {Edge} */ edge) => { apply(mapSet, map, [key, edge]); },
  });
  /** @type {string[]} */ const sources = [];
  for (let index = 0; index < length; index++) {
    const at = `redirects.${index}`;
    const redirect = own(redirects, toText(index));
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
    else if (apply(setHas, pagePaths, [from])) {
      add('redirect-shadows-page', `${at}.from`, 'a redirect source hides a page there');
    }
    if (!to) add('redirect-to', `${at}.to`, 'a redirect leads to a /path or an HTTP(S) URL with no space or control');
    if (typeof status !== 'number' || !isStatus(status)) {
      add('redirect-status', `${at}.status`, 'redirect status is 301, 302, 307 or 308');
    }
    if (from && !edges.has(from)) {
      edges.set(from, /** @type {Edge} */ ({ __proto__: null, local: to ? to.local : null, at: `${at}.to` }));
      defineProperty(sources, sources.length, dataEntry(from));
    }
  }
  // A reader follows one redirect to a page: one that leads to another source is a chain, or a loop when it returns.
  for (let source = 0; source < sources.length; source++) {
    const from = sources[source], { local, at } = edges.get(from);
    if (local === null || !edges.has(local)) continue;
    const seen = new SafeSet();
    apply(setAdd, seen, [from]);
    let next = /** @type {string | null} */ (local);
    while (next !== null && edges.has(next) && !apply(setHas, seen, [next])) {
      apply(setAdd, seen, [next]);
      next = edges.get(next).local;
    }
    if (next === from) add('redirect-loop', at, 'a redirect leads back to its own source');
    else add('redirect-chain', at, 'a redirect leads to another redirect; point it at where that one ends');
  }
}
