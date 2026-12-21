// The data surface-manifest.js builds from its reader's copies, on built-ins taken at load: its refusal, a record
// read that never reaches Object.prototype, null-prototype option records for the build plan, and the digest. The
// digest writes the JSON text JSON.stringify would write and hashes it by the Hash members taken at load, so no
// toJSON and no replaced Hash member runs.
import { createHash } from 'node:crypto';

const SavedReflect = Reflect, SavedObject = Object, SavedTypeError = TypeError, JSON_ = JSON;
const apply = SavedReflect.apply, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor;
const ownKeys = SavedReflect.ownKeys, protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn;
const create = SavedObject.create, freeze = SavedObject.freeze, isArray = Array.isArray, stringify = JSON_.stringify;
const OBJECT = SavedObject.prototype, hash = createHash;
const HASH = /** @type {import('node:crypto').Hash} */ (apply(protoOf, undefined, [hash('sha256')]));
const update = HASH.update, hexOf = HASH.digest;

/** @typedef {import('../model/types.js').Finding} Finding */

export class ManifestDataError extends SavedTypeError {
  /** @param {Finding} finding */
  constructor(finding) {
    super(`${finding.path}: ${finding.message}`);
    this.finding = finding;
  }
}

/** @param {string} path @param {string} message @returns {never} */
export function invalid(path, message) {
  throw new ManifestDataError({ code: 'manifest-data', path, message });
}

/** An empty record with no prototype: reading any member of it gives undefined. */
const NONE = freeze(create(null));

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !apply(isArray, undefined, [value]) &&
  (apply(protoOf, undefined, [value]) === OBJECT || apply(protoOf, undefined, [value]) === null);

/** `value` when it is a record, else an empty one, so a member read of a list, a string or nothing gives undefined
 * as it did, and never what Object.prototype holds. @param {unknown} value @returns {Record<string, unknown>} */
export const record = (value) => isRecord(value) ? value : NONE;

/** A record this module wrote as a literal, its literal members too, on a null prototype, so the build plan never
 * finds an option or report key it was not given on Object.prototype. Lists and the reader's copies are kept.
 * @template T @param {T} value @returns {T} */
export function bare(value) {
  if (value === null || typeof value !== 'object' || apply(protoOf, undefined, [value]) !== OBJECT) return value;
  /** @type {Record<PropertyKey, unknown>} */ const to = create(null);
  const keys = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    const entry = { __proto__: null, value: bare(/** @type {Record<PropertyKey, unknown>} */ (value)[keys[i]]),
      writable: true, enumerable: true, configurable: true };
    apply(define, undefined, [to, keys[i], entry]);
  }
  return /** @type {T} */ (to);
}

/** @param {unknown} value */
const skipped = (value) => value === undefined || typeof value === 'function' || typeof value === 'symbol';

/** The JSON text JSON.stringify writes for this module's data: a skipped member is left out of a record and is null
 * in a list. The saved JSON.stringify sees primitives only, so no toJSON is looked up. @param {unknown} value
 * @returns {string} */
function textOf(value) {
  if (value === null || typeof value !== 'object') return apply(stringify, JSON_, [value]);
  let out = '';
  if (apply(isArray, undefined, [value])) {
    const list = /** @type {unknown[]} */ (value);
    for (let i = 0; i < list.length; i++) out += `${i ? ',' : ''}${skipped(list[i]) ? 'null' : textOf(list[i])}`;
    return `[${out}]`;
  }
  const keys = apply(ownKeys, undefined, [value]);
  for (let i = 0, n = 0; i < keys.length; i++) {
    const key = keys[i], entry = apply(describe, undefined, [value, key]);
    if (typeof key !== 'string' || !entry || !apply(hasOwn, undefined, [entry, 'value']) || skipped(entry.value) ||
      !apply(hasOwn, undefined, [entry, 'enumerable']) || entry.enumerable !== true) continue;
    out += `${n++ ? ',' : ''}${apply(stringify, JSON_, [key])}:${textOf(entry.value)}`;
  }
  return `{${out}}`;
}

/** The SHA-256 of a value's JSON text, by the createHash and Hash members taken at load. @param {unknown} value */
export function digest(value) {
  const state = hash('sha256');
  apply(update, state, [textOf(value)]);
  return 'sha256:' + apply(hexOf, state, ['hex']);
}
