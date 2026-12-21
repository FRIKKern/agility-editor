import { fieldPath } from './binding.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {{ priority?: number, readingGroup?: string, keepTogether?: boolean, fallbackKind?: string,
 *   boundFieldRefs?: string[], role?: string, emphasis?: string }} AuthorIntent */

// Built-ins are taken at load, as page code may replace them or a prototype's member later. Loops are indexed and
// results are defined, never assigned or pushed, so no iterator or planted setter runs.
const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf;
const hasOwn = Object.hasOwn, create = Object.create, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const isFinite = Number.isFinite, exec = RegExp.prototype.exec, trim = String.prototype.trim, SavedString = String;
const OBJECT = Object.prototype, ARRAY = Array.prototype, SavedSet = Set, SavedTypeError = TypeError;
const setHas = Set.prototype.has, setAdd = Set.prototype.add, setDelete = Set.prototype.delete;
const TOKEN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    enumerable: true, writable: true, configurable: true })]);
}
/** @param {unknown[]} list @param {unknown} value */
const append = (list, value) => put(list, list.length, value);

/** Each as a string, sorted by code unit as Array.prototype.sort does: a stable merge. @param {unknown[]} list */
function sorted(list) {
  const n = list.length;
  /** @type {string[]} */ let from = [];
  for (let i = 0; i < n; i++) put(from, i, apply(SavedString, undefined, [list[i]]));
  for (let w = 1; w < n; w *= 2) {
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < n; s += 2 * w) {
      const mid = s + w < n ? s + w : n, end = s + 2 * w < n ? s + 2 * w : n;
      for (let i = s, j = mid, k = s; k < end; k++) {
        put(to, k, i < mid && (j >= end || from[i] <= from[j]) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** @param {unknown} value */
const token = (value) => typeof value === 'string' && apply(exec, TOKEN, [value]) !== null;
/** @param {unknown} value */
const group = (value) => typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;
/** @type {Record<string, [(value: unknown) => boolean, string]>} */
const rules = {
  priority: [(value) => apply(isSafeInteger, undefined, [value]) && /** @type {number} */ (value) >= 0,
    'priority is a nonnegative safe integer'],
  readingGroup: [group, 'readingGroup is a nonempty string without surrounding whitespace'],
  keepTogether: [(value) => typeof value === 'boolean', 'keepTogether is a boolean'],
  fallbackKind: [token, 'fallbackKind is a lowercase token'],
  role: [token, 'role is a lowercase token'],
  emphasis: [token, 'emphasis is a lowercase token'],
};
const fields = ['priority', 'readingGroup', 'keepTogether', 'fallbackKind', 'boundFieldRefs', 'role', 'emphasis'];

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isDataRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = apply(protoOf, undefined, [value]);
  return proto === OBJECT || proto === null;
}

/** One read of a value that may be a proxy. What a trap throws is never touched: a fresh TypeError takes its place,
 * so a caller's catch can tell its own refusals apart. @template T @param {() => T} get @returns {T} */
function read(get) {
  try {
    return get();
  } catch {
    throw new SavedTypeError('cannot be read as JSON data');
  }
}

/** Copy the JSON data contract without invoking accessors or dropping hidden properties. It throws what `invalid`
 * throws, or a fresh TypeError for a value a proxy trap makes unreadable, never what the trap threw.
 * @param {unknown} value @param {string} path @param {(path: string, message: string) => never} invalid
 * @param {Set<unknown>} [ancestors] @returns {any}
 */
export function copyData(value, path, invalid, ancestors = construct(SavedSet, [])) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  const list = read(() => apply(isArray, undefined, [value]));
  const plain = read(() => list ? apply(protoOf, undefined, [value]) === ARRAY : isDataRecord(value));
  if (!plain || apply(setHas, ancestors, [value])) invalid(path, 'expected acyclic JSON data');
  const keys = read(() => apply(ownKeys, undefined, [value]));
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') invalid(path, 'expected string keys');
  const length = list ? read(() => /** @type {unknown[]} */ (value).length) : 0;
  // The length is checked before any arithmetic: a proxy's length may be an object whose coercion throws.
  if (list && (!apply(isSafeInteger, undefined, [length]) || keys.length !== length + 1)) {
    invalid(path, 'expected a dense list');
  }
  const names = list ? null : sorted(keys);
  apply(setAdd, ancestors, [value]);
  /** @type {object} */ const copy = list ? [] : {};
  for (let i = 0; i < (names ? names.length : length); i++) {
    const key = names ? names[i] : `${i}`;
    const entry = read(() => apply(describe, undefined, [value, key]));
    if (!entry?.enumerable || !apply(hasOwn, undefined, [entry, 'value'])) {
      invalid(path, 'expected enumerable data properties');
    }
    put(copy, key, copyData(entry.value, `${path}.${key}`, invalid, ancestors));
  }
  apply(setDelete, ancestors, [value]);
  return copy;
}

/** One read of a value that may be a proxy, or `fallback` if a trap throws. What it threw is never touched.
 * @template T, F @param {() => T} get @param {F} fallback @returns {T | F} */
function attempt(get, fallback) {
  try {
    return get();
  } catch {
    return fallback;
  }
}

/** Read the references once, each by its descriptor, so what is checked is what is kept.
 * @param {unknown} refs @returns {{ findings: Finding[], refs: string[] }} */
function readRefs(refs) {
  const path = 'intent.boundFieldRefs';
  const keys = attempt(() => apply(isArray, undefined, [refs]) && apply(protoOf, undefined, [refs]) === ARRAY
    ? apply(ownKeys, undefined, [refs]) : null, null);
  const length = attempt(() => keys ? /** @type {unknown[]} */ (refs).length : NaN, NaN);
  if (!keys || !apply(isSafeInteger, undefined, [length]) || keys.length !== length + 1) {
    return { findings: [{ code: 'intent-refs', path, message: 'boundFieldRefs is a dense list of field paths' }],
      refs: [] };
  }
  const seen = construct(SavedSet, []);
  /** @type {Finding[]} */ const findings = [];
  /** @type {string[]} */ const kept = [];
  for (let index = 0; index < length; index++) {
    const entry = attempt(() => apply(describe, undefined, [refs, index]), undefined);
    const at = `${path}[${index}]`;
    // An accessor's descriptor holds no own `value`: reading one would reach Object.prototype.
    const field = entry && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
    if (!entry?.enumerable || !fieldPath(field))
      append(findings, { code: 'intent-ref', path: at, message: 'each reference is a safe field path' });
    else if (apply(setHas, seen, [field]))
      append(findings, { code: 'intent-ref-duplicate', path: at, message: 'a field path may occur only once' });
    else {
      apply(setAdd, seen, [field]);
      append(kept, field);
    }
  }
  return { findings, refs: kept };
}

/** Read an intent once: its findings, and the values they were found on. A proxy trap that throws is a finding.
 * @param {unknown} intent @returns {{ findings: Finding[], values: Record<string, unknown> }} */
function inspect(intent) {
  // No prototype: a key the intent does not hold reads as undefined, never as one Object.prototype was given.
  /** @type {Record<string, unknown>} */ const values = apply(create, undefined, [null]);
  if (intent === undefined) return { findings: [], values };
  const keys = attempt(() => isDataRecord(intent) ? apply(ownKeys, undefined, [intent]) : null, null);
  if (!keys) return { findings: [{ code: 'intent-shape', path: 'intent', message: 'intent is a plain data record' }],
    values };
  /** @type {Finding[]} */ const findings = [];
  const order = sorted(keys);
  for (let i = 0; i < order.length; i++) {
    const key = order[i];
    if (key === 'boundFieldRefs' || apply(hasOwn, undefined, [rules, key])) continue;
    append(findings, { code: 'intent-key', path: `intent.${key}`, message: 'unrecognized author-intent field' });
  }
  for (let i = 0; i < fields.length; i++) {
    const key = fields[i];
    // Null, which a descriptor read never returns, stands for one a trap made unreadable.
    const entry = attempt(() => apply(describe, undefined, [intent, key]), null);
    if (entry === undefined) continue;
    if (!entry?.enumerable || !apply(hasOwn, undefined, [entry, 'value'])) {
      append(findings, { code: 'intent-data', path: `intent.${key}`, message: 'intent fields are enumerable data' });
    } else if (key === 'boundFieldRefs') {
      const got = readRefs(entry.value);
      for (let j = 0; j < got.findings.length; j++) append(findings, got.findings[j]);
      put(values, key, got.refs);
    } else {
      const rule = rules[key];
      if (!rule[0](entry.value)) append(findings, { code: 'intent-value', path: `intent.${key}`, message: rule[1] });
      put(values, key, entry.value);
    }
  }
  return { findings, values };
}

/** Validate explicit metadata without coercion or defaults. An omitted intent is valid for existing blocks. Never
 * throws: a proxy whose trap throws is a finding.
 * @param {unknown} [intent] @returns {Finding[]}
 */
export function validateIntent(intent) {
  return inspect(intent).findings;
}

export class IntentError extends Error {
  // Defined, not assigned: no planted setter runs.
  name = 'IntentError';
  /** @type {Finding[]} */ findings;
  /** @param {Finding[]} findings */
  constructor(findings) {
    super(`${findings[0].path}: ${findings[0].message}`);
    this.findings = findings;
  }
}

/** Make a detached copy with stable property and reference order. Check any required bindings against the copy.
 * Throws only an IntentError, for either argument.
 * @param {unknown} [intent] @param {readonly string[]} [requiredFieldRefs] @returns {AuthorIntent}
 */
export function normalizeIntent(intent, requiredFieldRefs = []) {
  // The copy is built from the one read that was checked: a proxy may answer a second read differently.
  const seen = inspect(intent), values = seen.values;
  if (seen.findings.length) throw new IntentError(seen.findings);
  /** @type {AuthorIntent} */ const normalized = {};
  for (let i = 0; i < fields.length; i++) {
    const key = fields[i], value = values[key];
    if (value === undefined) continue;
    put(normalized, key, key === 'boundFieldRefs' ? sorted(/** @type {string[]} */ (value)) : value === 0 ? 0
      : value);
  }
  // Read as bound references are; a repeat is allowed here.
  const required = readRefs(requiredFieldRefs);
  for (let i = 0; i < required.findings.length; i++) {
    if (required.findings[i].code !== 'intent-ref-duplicate') throw new IntentError([{ code: 'intent-ref-required',
      path: 'requiredFieldRefs', message: 'required field references are a list of safe field paths' }]);
  }
  const bound = construct(SavedSet, []);
  const refs = /** @type {string[]} */ (values.boundFieldRefs ?? []);
  for (let i = 0; i < refs.length; i++) apply(setAdd, bound, [refs[i]]);
  const wanted = sorted(required.refs);
  /** @type {Finding[]} */ const missing = [];
  for (let i = 0; i < wanted.length; i++) {
    if (!apply(setHas, bound, [wanted[i]])) append(missing, { code: 'intent-ref-missing',
      path: 'intent.boundFieldRefs', message: `missing required field reference ${wanted[i]}` });
  }
  if (missing.length) throw new IntentError(missing);
  return normalized;
}
