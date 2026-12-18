// The rules a new block's fields meet wherever one is added: a composition's members (composition-admission.js)
// and an agent's insert-after (agent-proposal.js). Each holds a value patch-block would write to that type.
// The section and the block are read as data: the block list, the block and each of its fields count only as own
// enumerable data properties, each described once, so a hole is never filled from Array.prototype, an inherited or
// getter type names nothing, a getter never runs, and a replaced Array, Object, Set or RegExp method changes no
// finding. A block a proxy trap makes unreadable is refused as a block of no known type, never thrown on.

import { applyBlockPatch } from '../ops/patch-block.js';
import { OpRefused } from '../ops/place.js';

/** @import { Finding, Section } from '../model/types.js' */

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, ownKeys = Reflect.ownKeys;
const hasOwn = Object.hasOwn, freeze = Object.freeze, isArray = Array.isArray, apply = Reflect.apply;
const exec = RegExp.prototype.exec, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const isSafeInteger = Number.isSafeInteger;

// Each part starts with a letter, so a minted suffix (-1, -2) never reads as part of an id or key.
export const TOKEN = /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/;
export const TYPES = freeze(['heading', 'paragraph', 'figure', 'quote', 'action', 'callout', 'list', 'form']);
/** @type {Record<string, true>} */ const KNOWN = { __proto__: null };
for (let i = 0; i < TYPES.length; i += 1) KNOWN[TYPES[i]] = true;
const TYPE_FINDING = `type is one of ${TYPES.join(', ')}`;
// Look fields the catalogue sets and patch-block does not edit; each is a lowercase token.
/** @type {Record<string, true>} */ const LOOKS = { __proto__: null, tone: true, kind: true };

/** Whether `value` is a string TOKEN matches, asked of the RegExp built-in. @param {unknown} value */
const token = (value) => typeof value === 'string' && apply(exec, TOKEN, [value]) !== null;

/** `value` written at `key` of `target` as a plain data property, so no setter fires; the descriptor has no
 * prototype, so no inherited get or set mixes in.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  define(target, key, /** @type {PropertyDescriptor} */ (entry));
}

/** An own data property's value, described once; an absent key or an accessor holds none. `listed` asks for an
 * enumerable one; an Error's own `message` is not enumerable. @param {object} record @param {PropertyKey} key
 * @param {boolean} [listed] */
function own(record, key, listed = true) {
  const found = describe(record, key);
  return found === undefined || !hasOwn(found, 'value') || (listed && found.enumerable !== true) ? undefined
    : found.value;
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object';

/** @typedef {Map<object, Record<string, PropertyDescriptor | null>>} Described */

/** `key` of `record` described through `seen`, so an object reached twice is never described twice; null if absent.
 * @param {Described} seen @param {object} record @param {string} key */
function described(seen, record, key) {
  let slots = apply(mapGet, seen, [record]);
  if (slots === undefined) apply(mapSet, seen, [record, slots = /** @type {any} */ ({ __proto__: null })]);
  if (!hasOwn(slots, key)) put(slots, key, describe(record, key) ?? null);
  return slots[key];
}

/** An own enumerable data property's value, described once per call. @param {Described} seen @param {object} record
 * @param {string} key */
function field(seen, record, key) {
  const found = described(seen, record, key);
  return found === null || !hasOwn(found, 'value') || found.enumerable !== true ? undefined : found.value;
}

/**
 * The block at `index` of the section's own `blocks` list, its string keys in order, each described once: `fields`
 * holds its own enumerable fields as [name, value, data], with `data` false and no value for an accessor; `bound` says
 * whether it has any own `binding`. Null when the block is not an object or cannot be read.
 * @param {unknown} section @param {number} index
 */
function readBlock(section, index) {
  try {
    if (!isObject(section) || !isSafeInteger(index) || index < 0) return null;
    /** @type {Described} */ const seen = new Map();
    const blocks = field(seen, section, 'blocks');
    if (!isObject(blocks) || !isArray(blocks)) return null;
    const block = field(seen, blocks, `${index}`);
    if (!isObject(block) || isArray(block)) return null;
    const keys = ownKeys(block);
    /** @type {[string, unknown, boolean][]} */ const fields = [];
    let bound = false;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const found = described(seen, block, key);
      if (found === null) continue;
      if (key === 'binding') bound = true;
      if (found.enumerable !== true) continue;
      const data = hasOwn(found, 'value');
      put(fields, fields.length, [key, data ? found.value : undefined, data]);
    }
    return { fields, bound };
  } catch {
    return null;
  }
}

/** The own data `code` and `message` of a refusal. @param {OpRefused} error */
const refusal = (error) => {
  const code = own(error, 'code', false), message = own(error, 'message', false);
  return { code: typeof code === 'string' ? code : '', message: typeof message === 'string' ? message : '' };
};

/**
 * Findings for the block at `index` of a valid section: its type is one the palette makes, it binds no document
 * field, and every other field holds a value patch-block would write to that type (or is a look token).
 * @param {Section} section @param {number} index @param {string} at @returns {Finding[]}
 */
export function blockFindings(section, index, at) {
  /** @type {Finding[]} */ const findings = [];
  const block = readBlock(section, index);
  let type, id;
  if (block !== null) {
    for (let i = 0; i < block.fields.length; i += 1) {
      const entry = block.fields[i];
      if (entry[0] === 'type') type = entry[1];
      else if (entry[0] === 'id') id = entry[1];
    }
  }
  if (block === null || typeof type !== 'string' || !hasOwn(KNOWN, type)) {
    put(findings, 0, { code: 'block-type', path: `${at}.type`, message: TYPE_FINDING });
    return findings;
  }
  if (block.bound) {
    put(findings, 0, { code: 'block-binding', path: `${at}.binding`, message: 'a new block binds no document field' });
    return findings;
  }
  for (let i = 0; i < block.fields.length; i += 1) {
    const entry = block.fields[i], field = entry[0], value = entry[1];
    if (field === 'type' || field === 'id') continue;
    if (!entry[2]) {
      put(findings, findings.length, { code: 'block-field', path: `${at}.${field}`,
        message: `${field}: expected enumerable own data properties` });
      continue;
    }
    const set = { __proto__: null };
    put(set, field, value);
    try {
      applyBlockPatch(section, /** @type {any} */ ({ __proto__: null, op: 'patch-block', id, set }));
    } catch (error) {
      if (!(error instanceof OpRefused)) throw error;
      const { code, message } = refusal(error);
      if (code === 'field' && hasOwn(LOOKS, field) && token(value)) continue;
      put(findings, findings.length, { code: 'block-field', path: `${at}.${field}`, message: `${field}: ${message}` });
    }
  }
  return findings;
}

/**
 * `value` and every object under it frozen: own enumerable data properties only, each object walked once, so a
 * getter never runs, a cycle or a shared child is frozen once, and a replaced Object method changes nothing.
 * @template T @param {T} value @returns {T}
 */
export function deepFreeze(value) {
  /** @type {Map<object, true>} */ const seen = new Map();
  /** @param {unknown} node */
  const walk = (node) => {
    if (typeof node === 'function') freeze(node);
    if (!isObject(node)) return;
    const item = /** @type {object} */ (node);
    if (apply(mapGet, seen, [item]) === true) return;
    apply(mapSet, seen, [item, true]);
    const keys = ownKeys(item);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key === 'string') walk(own(item, key));
    }
    freeze(item);
  };
  walk(value);
  return freeze(value);
}
