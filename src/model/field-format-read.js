// What field-format.js reads from a format config, its choice options and a stored list, as own data with every
// built-in taken at module load. Each object is read once per call: its kind, then its keys, then each string key's
// descriptor, kept in the call's WeakMap, so an object met twice (options that are also the stored list) is read
// once. No getter, setter or prototype member runs or supplies a value. A list's own `length` must be a whole number
// from 0 to 2^32 - 1 and its items exactly the indexes below it. A revoked or throwing proxy is no data: a config
// or options that cannot be read is refused with a FieldFormatError, a stored list that cannot be read falls back.
import { normalizeFieldValue } from './field-presets.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, protoOf = Reflect.getPrototypeOf;
const create = Object.create, hasOwn = Object.hasOwn, OBJECT = Object.prototype, isArray = Array.isArray;
const isInteger = Number.isInteger, isSafe = Number.isSafeInteger, toNumber = Number;
const SavedTypeError = TypeError, SavedMap = Map, SavedSet = Set;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has, setHas = Set.prototype.has;
const weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set, SavedWeakMap = WeakMap;
const exec = RegExp.prototype.exec, slice = String.prototype.slice, trim = String.prototype.trim;

/** @typedef {{ enumerable: boolean, data: boolean, value: unknown }} Slot */
/** @typedef {{ list: boolean, plain: boolean, names: (string | null)[], at: Record<string, Slot>,
 *   length: number }} OwnRead */
/** @typedef {WeakMap<object, OwnRead | null>} Memo */
/** @typedef {{ type: string, fallback: unknown, maxWidth: unknown, zero: string | false | undefined,
 *   choices: Map<string, string> | undefined }} FormatRead */

export class FieldFormatError extends SavedTypeError {
  name = 'FieldFormatError';
  /** @type {string} */ path;
  /** @param {string} path @param {string} message */
  constructor(path, message) {
    super(`${path}: ${message}`);
    this.path = path;
  }
}

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A fresh per-call memo of own reads. @returns {Memo} */
export const freshMemo = () => construct(SavedWeakMap, []);

/** The match of `pattern` in `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const run = (pattern, text) => apply(exec, pattern, [text]);
/** Whether `pattern` matches `text`. @param {RegExp} pattern @param {string} text */
export const test = (pattern, text) => run(pattern, text) !== null;
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);

/** The text with every match of the global `pattern` replaced by `by`. @param {string} text
 * @param {RegExp} pattern @param {string} by */
export function swap(text, pattern, by) {
  pattern.lastIndex = 0;
  let out = '', at = 0, found = run(pattern, text);
  while (found !== null) {
    out += cut(text, at, found.index) + by;
    at = found.index + found[0].length;
    found = run(pattern, text);
  }
  return out + cut(text, at);
}

const SURROGATES = /\p{Cs}/gu, SPACES = /\s+/gu, CONTROLS = /[\p{Cc}\p{Bidi_Control}]/gu, RUNS = / +/g;
const INVISIBLE = /[^\s\p{M}\p{Default_Ignorable_Code_Point}]/u;

/** @param {string} text */
export const clean = (text) => apply(trim, swap(swap(swap(swap(text, SURROGATES, '�'), SPACES, ' '), CONTROLS, ''),
  RUNS, ' '), []);
/** @param {string} text */
export const visible = (text) => test(INVISIBLE, text);

/** @param {string} preset @param {unknown} value */
export function normalized(preset, value) {
  const result = normalizeFieldValue(preset, value);
  if (result.ok === true && typeof result.value === 'string') return result.value;
}

const INDEX = /^(0|[1-9]\d*)$/;
/** Whether `key` is an array index. @param {string} key */
const isIndex = (key) => test(INDEX, key) && toNumber(key) < 0xffffffff;

/** One read of an object: its kind, then, for a list or plain record, its keys and each string key's descriptor.
 * A trap's throw, or a list without a whole own `length`, gives null. @param {unknown} value @param {Memo} memo
 * @returns {OwnRead | null} */
function readOwn(value, memo) {
  if (value === null || typeof value !== 'object') return null;
  const seen = apply(weakGet, memo, [value]);
  if (seen !== undefined) return seen;
  /** @type {OwnRead | null} */ let got = null;
  try {
    const list = apply(isArray, undefined, [value]), proto = list ? null : apply(protoOf, undefined, [value]);
    /** @type {OwnRead} */ const read = create(null);
    put(read, 'list', list);
    put(read, 'plain', !list && (proto === OBJECT || proto === null));
    put(read, 'names', []);
    put(read, 'at', create(null));
    put(read, 'length', -1);
    if (list || read.plain) {
      const keys = apply(ownKeys, undefined, [value]);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        put(read.names, i, typeof key === 'string' ? key : null);
        if (typeof key !== 'string') continue;
        const entry = apply(describe, undefined, [value, key]);
        if (entry === undefined) continue;
        const data = apply(hasOwn, undefined, [entry, 'value']);
        put(read.at, key, { __proto__: null, enumerable: entry.enumerable === true, data,
          value: data ? entry.value : undefined });
      }
    }
    const length = list ? read.at.length : undefined;
    if (list) {
      const size = length !== undefined && length.data ? length.value : -1;
      if (typeof size !== 'number' || !apply(isInteger, undefined, [size]) || size < 0 || size > 0xffffffff) {
        throw new SavedTypeError('length');
      }
      put(read, 'length', size);
    }
    got = read;
  } catch {
    got = null;
  }
  apply(weakSet, memo, [value, got]);
  return got;
}

/** An own enumerable key's value, as the read saw it; an accessor gives undefined. @param {OwnRead} read
 * @param {string} key */
const valueAt = (read, key) => {
  const slot = read.at[key];
  return slot !== undefined && slot.enumerable ? slot.value : undefined;
};

/** @param {unknown} options @param {Memo} memo */
function readChoices(options, memo) {
  const read = readOwn(options, memo);
  if (read === null || (!read.list && !read.plain)) {
    throw new FieldFormatError('config.options', 'expected a list or label record');
  }
  const error = 'expected unique nonempty choice IDs with visible labels', list = read.list, names = read.names;
  if (list && names.length !== read.length + 1) throw new FieldFormatError('config.options', error);
  const choices = /** @type {Map<string, string>} */ (construct(SavedMap, []));
  let size = 0;
  for (let i = 0; i < names.length; i++) {
    const key = names[i];
    if (list && key === 'length') continue;
    if (list && (key === null || !isIndex(key) || toNumber(key) >= read.length)) {
      throw new FieldFormatError('config.options', error);
    }
    const label = key !== null ? valueAt(read, key) : undefined;
    const id = list ? label : key;
    if (typeof id !== 'string' || typeof label !== 'string' || !visible(clean(id))
      || !visible(clean(label)) || apply(mapHas, choices, [id])) throw new FieldFormatError('config.options', error);
    apply(mapSet, choices, [id, label]);
    size++;
  }
  if (!size) throw new FieldFormatError('config.options', error);
  return choices;
}

const TYPES = construct(SavedSet, [['date', 'number', 'currency', 'boolean', 'url', 'email', 'enum', 'list',
  'rich-text', 'portableDoc']]);
const CODE = /^[A-Za-z]{3}$/;

/** The config, read once: a plain record of known enumerable data keys. @param {unknown} config @param {Memo} memo
 * @returns {FormatRead} */
export function readConfig(config, memo) {
  const read = readOwn(config, memo);
  if (read === null || !read.plain) throw new FieldFormatError('config', 'expected a plain data record');
  const type = valueAt(read, 'type');
  if (typeof type !== 'string' || !apply(setHas, TYPES, [type])) {
    throw new FieldFormatError('config.type', 'expected a supported field type');
  }
  const extra = type === 'currency' ? 'currency' : type === 'enum' || type === 'list' ? 'options' : undefined;
  for (let i = 0; i < read.names.length; i++) {
    const key = read.names[i];
    if (key === null || (key !== 'type' && key !== 'maxWidth' && key !== 'fallback' && key !== extra)) {
      throw new FieldFormatError('config', 'unknown option');
    }
    const slot = read.at[key];
    if (slot === undefined || !slot.enumerable || !slot.data) {
      throw new FieldFormatError(`config.${key}`, 'expected an enumerable data property');
    }
  }
  const fallback = valueAt(read, 'fallback'), maxWidth = valueAt(read, 'maxWidth');
  const currency = valueAt(read, 'currency'), options = valueAt(read, 'options');
  if (fallback !== undefined && typeof fallback !== 'string') {
    throw new FieldFormatError('config.fallback', 'expected a string');
  }
  if (maxWidth !== undefined && (!apply(isSafe, undefined, [maxWidth]) || /** @type {number} */ (maxWidth) < 0)) {
    throw new FieldFormatError('config.maxWidth', 'expected a nonnegative safe integer');
  }
  const zero = typeof currency === 'string' && test(CODE, currency) && normalized('money', `${currency} 0`);
  if (currency !== undefined && !zero) throw new FieldFormatError('config.currency', 'expected a supported code');
  const choices = type === 'enum' || options !== undefined ? readChoices(options, memo) : undefined;
  return /** @type {FormatRead} */ (/** @type {unknown} */ ({ __proto__: null, type, fallback, maxWidth, zero,
    choices }));
}

/** A stored list's items, each an own enumerable data value at an index below its own `length`; null for anything
 * else: no list, an unreadable one, a hole, an accessor, a hidden item or an index past the length.
 * @param {unknown} value @param {Memo} memo @returns {unknown[] | null} */
export function listItems(value, memo) {
  const read = readOwn(value, memo);
  if (read === null || !read.list) return null;
  const names = read.names;
  for (let i = 0; i < names.length; i++) {
    const key = names[i];
    if (key !== null && isIndex(key) && toNumber(key) >= read.length) return null;
  }
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < read.length; i++) {
    const slot = read.at[`${i}`];
    if (slot === undefined || !slot.enumerable || !slot.data) return null;
    put(items, i, slot.value);
  }
  return items;
}

/** The value as this call already read it: an object read before (the config passed as its own value, say) comes
 * back as a fresh copy of its own data keys, so no reader after this touches it again; null when it was unreadable.
 * @param {unknown} value @param {Memo} memo */
export function asRead(value, memo) {
  if (value === null || typeof value !== 'object') return value;
  const read = apply(weakGet, memo, [value]);
  if (read === undefined || read === null) return read === null ? null : value;
  const copy = read.list ? [] : create(null);
  if (read.list) apply(define, undefined, [copy, 'length', { __proto__: null, value: read.length, writable: true }]);
  for (let i = 0; i < read.names.length; i++) {
    const key = read.names[i], slot = key === null ? undefined : read.at[key];
    if (slot === undefined || !slot.data || (read.list && key === 'length')) continue;
    apply(define, undefined, [copy, key, { __proto__: null, value: slot.value, writable: true,
      enumerable: slot.enumerable, configurable: true }]);
  }
  return copy;
}

/** The choice's label, by the saved get. @param {Map<string, string>} choices @param {string} id */
export const labelOf = (choices, id) => apply(mapGet, choices, [id]);
