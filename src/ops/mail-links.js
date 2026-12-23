// Mail links and block anchors. Nodes, their content, anchors and the row are read as own enumerable data, each
// (object, key) once per call even when objects are shared: nothing inherited, no accessor run, a trap that throws
// is no value, and built-ins are the ones taken at load.
import { anchorCount, linkFragment } from './mail-fragments.js';
import { escape, isAnchorSlug, safeUrl } from './mail-markup.js';

/** @import {MailNode} from './mail-render.js' */
/** @import {DocValues} from '../model/binding.js' */
/** @typedef {'image-omitted' | 'image-description' | 'page-top-link' | 'message-top'} SimpleFallback */
/** @typedef {{ kind: 'broken-anchor' | 'ambiguous-anchor', href: string, label: string }
 *   | { kind: 'duplicate-anchor', slug: string }} AnchorFallback */
/** @typedef {{ kind: 'relative-action' | 'relative-image', href: string, label: string }
 *   | { kind: 'image-no-alt', label: string }} RelativeFallback */
/** @typedef {{ blockId: string } & ({ kind: SimpleFallback } | AnchorFallback | RelativeFallback)} MailFallback */
/** @typedef {{ sectionId?: string, targets?: ReadonlyMap<string, number>, pageUrl?: unknown,
 *   pictures?: import('./mail-attachments.js').Attachment[],
 *   top?: boolean, note: (reason: SimpleFallback | AnchorFallback | RelativeFallback) => void }} Row */

const { apply, getOwnPropertyDescriptor: describe } = Reflect;
const { hasOwn, freeze, create } = Object;
const { isArray } = Array, { isInteger } = Number;
const SafeMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const SafeURL = URL, { canParse } = URL;
const hrefOf = /** @type {() => string} */ (describe(URL.prototype, 'href')?.get);
const protocolOf = /** @type {() => string} */ (describe(URL.prototype, 'protocol')?.get);
const { toWellFormed } = String.prototype, { exec } = RegExp.prototype;
const HTTPS = /^https:\/\//i;

/** @param {unknown} map @param {unknown} key */
const get = (map, key) => apply(mapGet, map, [key]);
/** @param {unknown} map @param {unknown} key @param {unknown} value */
const put = (map, key, value) => apply(mapSet, map, [key, value]);
/** @param {string} value @returns {string} */
const wellFormed = (value) => apply(toWellFormed, value, []);

/** A reader for one call: own data property `key` of `value`, read once per (object, key) whoever shares the object.
 * Inherited, an accessor, a non-enumerable key (but a list's length), no object or a throwing trap is undefined. */
function reader() {
  const seen = new SafeMap();
  /** @param {unknown} value @param {string} key */
  return (value, key) => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    let keys = get(seen, value);
    if (keys === undefined) put(seen, value, keys = new SafeMap());
    if (apply(mapHas, keys, [key])) return get(keys, key);
    let out;
    try {
      const entry = describe(value, key);
      out = entry !== undefined && hasOwn(entry, 'value') && (entry.enumerable === true || key === 'length')
        ? entry.value : undefined;
    } catch {
      out = undefined;
    }
    put(keys, key, out);
    return out;
  };
}

/** @param {unknown} value */
function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !isArray(value);
  } catch {
    return false;
  }
}

/** How many entries the list `value` has as its own length, an array length (a whole number up to 2 ** 32 - 1); no
 * list, a trap that throws or a proxy's other length (Infinity, -1, 1.5) has none.
 * @param {unknown} value @param {ReturnType<typeof reader>} own */
function lengthOf(value, own) {
  try {
    if (!isArray(value)) return 0;
  } catch {
    return 0;
  }
  const length = own(value, 'length');
  return isInteger(length) && length >= 0 && length <= 0xffffffff ? /** @type {number} */ (length) : 0;
}

/** Entry `index` of a list as own data, a hole as undefined. Each index is read once in a call's one pass over the
 * list, so it is never cached: a sparse list with a huge length holds nothing in memory.
 * @param {unknown} list @param {number} index */
function at(list, index) {
  try {
    const entry = describe(/** @type {object} */ (list), `${index}`);
    return entry !== undefined && hasOwn(entry, 'value') && entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {unknown} value */
export function urlAttribute(value) {
  // An empty attribute lets validation report a missing URL alongside other findings.
  return typeof value === 'string' ? escape(value) : '';
}

/** @param {unknown} href @param {string} [sectionId] */
export const isPageTopLink = (href, sectionId) => href === '#' || (!!sectionId && href === `#${sectionId}`);

/** @param {unknown} content @param {ReturnType<typeof reader>} own */
function anchorOf(content, own) {
  const anchor = isRecord(content) ? own(content, 'anchor') : undefined;
  return (isRecord(anchor) ? own(anchor, 'slug') : undefined) ?? anchor;
}

/** A block anchor can make the section fragment a real target in the message.
 * @param {MailNode[]} nodes @param {string} [sectionId] */
export function mailPageTopSectionId(nodes, sectionId) {
  const own = reader(), length = lengthOf(nodes, own);
  for (let index = 0; index < length; index += 1) {
    if (anchorOf(own(at(nodes, index), 'content'), own) === sectionId) return undefined;
  }
  return sectionId;
}

/** Count the anchors as they will appear in HTML. @param {MailNode[]} nodes */
export function anchorTargets(nodes) {
  /** @type {Map<string, number>} */ const targets = new SafeMap();
  const own = reader(), length = lengthOf(nodes, own);
  for (let index = 0; index < length; index += 1) {
    const slug = anchorOf(own(at(nodes, index), 'content'), own);
    if (!isAnchorSlug(slug)) continue;
    const name = wellFormed(slug);
    put(targets, name, (get(targets, name) ?? 0) + 1);
  }
  return targets;
}

/** The row's own targets when they are a Map, read through the get taken at load, a count that is no number as
 * none; else undefined. The wrapper is set on a record with no prototype, so no inherited descriptor field is read.
 * @param {unknown} row @param {ReturnType<typeof reader>} own */
function targetsOf(row, own) {
  const targets = own(row, 'targets');
  try {
    get(targets, '');
  } catch {
    return undefined;
  }
  const out = create(null);
  out.get = (/** @type {string} */ key) => {
    const count = get(targets, key);
    return typeof count === 'number' ? count : undefined;
  };
  return freeze(out);
}

/** Notes `reason` through the row's own note, when it is a function; one that throws (a revoked proxy) notes
 * nothing. @param {unknown} row
 * @param {ReturnType<typeof reader>} own @param {SimpleFallback | AnchorFallback | RelativeFallback} reason */
function note(row, own, reason) {
  const said = own(row, 'note');
  if (typeof said !== 'function') return;
  try {
    apply(said, row, [reason]);
  } catch {
    // A note that cannot run is no note; the row still renders.
  }
}

/** @param {DocValues} content @param {Row} row */
export function rowAnchor(content, row) {
  const own = reader(), slug = anchorOf(content, own);
  if (!isAnchorSlug(slug)) return '';
  const count = targetsOf(row, own)?.get(wellFormed(slug));
  if (typeof count === 'number' && count > 1) {
    note(row, own, { kind: 'duplicate-anchor', slug: wellFormed(slug) });
    return '';
  }
  return ` id="${escape(slug)}"`;
}

/** Reports a fragment that cannot link to exactly one row. @param {unknown} href @param {string} label
 * @param {Row} row */
export function anchorFallback(href, label, row) {
  const own = reader(), targets = targetsOf(row, own);
  if (!targets || typeof href !== 'string' || !(href.length > 0 && href[0] === '#') || !safeUrl(href, true)) {
    return false;
  }
  const count = anchorCount(/** @type {ReadonlyMap<string, number>} */ (targets), linkFragment(href));
  if (count === 1) return false;
  note(row, own, { kind: count ? 'ambiguous-anchor' : 'broken-anchor', href: wellFormed(href), label });
  return true;
}

/** A site path read against the page's own address, when that is https: what an inbox can load. Else ''.
 * @param {string} path @param {unknown} pageUrl */
export function pageAddress(path, pageUrl) {
  if (typeof pageUrl !== 'string' || apply(exec, HTTPS, [pageUrl]) === null || !canParse(path, pageUrl)) return '';
  const url = new SafeURL(path, pageUrl);
  return apply(protocolOf, url, []) === 'https:' ? apply(hrefOf, url, []) : '';
}
