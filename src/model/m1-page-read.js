// The M1 check's one read of a section: a copy of its own enumerable data, by descriptor, so no getter runs, no proxy
// answers twice and no prototype supplies a key. A list keeps its exact own length; a hole in it, a length no list
// could have, or a value a trap makes unreadable is a fault at its path, never quietly left out. It runs beside page
// code that may replace a built-in's member, so each one it uses is taken here, once, and loops are indexed.
import { isList, ownData, ownLength } from './own-data.js';
import { apply, holds, push, run } from './locale-tag.js';
import { trimSpace } from './short-label.js';

/** @typedef {import('./types.js').Finding} Finding */

const construct = Reflect.construct, defineProperty = Reflect.defineProperty, hasOwn = Object.hasOwn;
const keysOf = Object.keys, SavedSet = Set, setAdd = Set.prototype.add, setDelete = Set.prototype.delete;
const isInteger = Number.isInteger;

/** Defines `value` at `key` as plain data, by a descriptor with no prototype. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** @param {string} path @param {string | number} key */
const at = (path, key) => (path ? `${path}.${key}` : `${key}`);

/** An array index written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key;
}

/**
 * A copy of `value`'s own data, with the path of each fault pushed to `faults`: an unreadable value or a list with
 * an unreadable length is left out, and a list with a hole is cut at its first hole. A cycle is left out.
 * @param {unknown} value @param {string[]} faults @param {string} [path] @param {Set<unknown>} [seen]
 * @returns {unknown}
 */
export function readOwn(value, faults, path = '', seen = construct(SavedSet, [])) {
  if (typeof value === 'function' || typeof value === 'symbol') return;
  if (value === null || typeof value !== 'object') return value;
  if (holds(seen, value)) return;
  const data = ownData(value), list = isList(value), length = list ? ownLength(value) : 0;
  if (!data || length < 0) return void push(faults, path);
  apply(setAdd, seen, [value]);
  const keys = apply(keysOf, undefined, [data]);
  /** @type {Record<string, unknown> | unknown[]} */ const copy = list ? [] : {};
  if (list) {
    for (let i = 0; i < length; i++) {
      if (!apply(hasOwn, undefined, [data, `${i}`])) {
        push(faults, at(path, i));
        break;
      }
      put(copy, i, readOwn(data[i], faults, at(path, i), seen));
    }
  }
  for (let i = 0; i < keys.length; i++) {
    if (list && isIndex(keys[i])) continue;
    const kept = readOwn(data[keys[i]], faults, at(path, keys[i]), seen);
    if (kept !== undefined) put(copy, keys[i], kept);
  }
  apply(setDelete, seen, [value]);
  return copy;
}

/** @param {unknown} value */
export const hasText = (value) => typeof value === 'string' && trimSpace(value) !== '';
/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A list's own items from 0 to its length, a hole as undefined; none for anything but a list. @param {unknown} value
 * @returns {unknown[]} */
export function itemsOf(value) {
  const length = ownLength(value), data = ownData(value);
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; data && i < length; i++) push(items, data[i]);
  return items;
}

/** A finding for each hole or unreadable value: a block's is that block's id finding. @param {string[]} faults */
export function unread(faults) {
  /** @type {Finding[]} */ const findings = [];
  for (let i = 0; i < faults.length; i++) {
    const path = faults[i], block = run(BLOCK_PATH, path) !== null;
    push(findings, block ? { code: 'block-id', path: `${path}.id`, message: 'each block needs a unique, nonempty id' }
      : { code: 'section', path, message: 'a section is data the validator can read' });
  }
  return findings;
}

const BLOCK_PATH = /^blocks\.\d+$/;
