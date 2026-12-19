// What doc-snapshot.js reads from a caller, as own data, with every built-in taken at load. One reader per call keeps
// one WeakMap: each object's list-ness and prototype are read once, its own keys once, and each own key described
// once, into a null-prototype copy, so an alias or a shared subtree met twice is read once, and a second read can
// never show a proxy's other face. Only reads are memoised, never verdicts: a shared subtree is written out, and its
// depth, cycles and unsafe keys checked, each time it is met, as the canonical text writes it, and every visit and
// every own key is charged to the call's budget, a memo hit included. A callable proxy is refused before a trap runs.
const SavedReflect = Reflect, SavedTypeError = TypeError, SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, isArray = Array.isArray, hasOwn = Object.hasOwn;
const isFinite = Number.isFinite, isInteger = Number.isInteger, sort = Array.prototype.sort;
const parse = JSON.parse, stringify = JSON.stringify, create = Object.create;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const OBJECT = Object.prototype, ARRAY = Array.prototype;

/** How many values and own keys one call may read, memo hits included. */
export const STEPS = 1000000;
/** How many objects may enclose a value. */
export const DEPTH = 128;
const MAX_LENGTH = 0xffffffff;
// A place is keyed by its block's id, and a block id may be every string (src/model/migrate-section.js), so in a
// section the snapshot keeps at doc.sections[n] (docs/PAGE-SHAPE.md), a key of layout.frames.<frame>.places that is
// one of that section's block ids is data, __proto__ included. `#` is a list index, `*` a record key of every name.
const PLACES = ['doc', 'sections', '#', 'layout', 'frames', '*', 'places'];
const SECTION = 3, PLACES_AT = 7;
// No own descriptor at all: told apart from an own `{ value: undefined }`, which is data JSON cannot write.
/** @type {Slot} */ const MISSING = { __proto__: null, value: undefined, data: false, enumerable: false };

/** @param {string} message @returns {never} */
export function invalid(message) {
  throw new SavedTypeError(`Invalid document snapshot: ${message}`);
}

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @param {string} key */
const unsafe = (key) => key === '__proto__' || key === 'constructor' || key === 'prototype';

/** A canonical array index below `length`, else -1. @param {PropertyKey} key @param {number} length */
function indexIn(key, length) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < length && `${index}` === key ? index : -1;
}

/** Where a member stands on the path from the snapshot to a section's places, or null off it.
 * @typedef {{ __proto__?: null, at: number, ids: Record<string, true> | undefined }} Scope
 * @param {Scope | null} scope @param {string | number} member @param {Record<string, true>} [ids]
 * @returns {Scope | null} */
function step(scope, member, ids) {
  if (!scope || scope.at >= PLACES_AT) return null;
  const want = PLACES[scope.at];
  const on = want === '#' ? typeof member === 'number' : want === '*' ? typeof member === 'string' : want === member;
  if (!on) return null;
  return { __proto__: null, at: scope.at + 1, ids: scope.at === SECTION ? ids : scope.ids };
}

/** A section's string block ids, read from the JSON its checked blocks became, never from the input again.
 * @param {string} json @returns {Record<string, true>} */
function blockIds(json) {
  const blocks = apply(parse, undefined, [json]);
  /** @type {Record<string, true>} */ const ids = create(null);
  if (!apply(isArray, undefined, [blocks])) return ids;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block === null || typeof block !== 'object' || apply(isArray, undefined, [block])) continue;
    if (apply(hasOwn, undefined, [block, 'id']) && typeof block.id === 'string') put(ids, block.id, true);
  }
  return ids;
}

/** @typedef {{ __proto__: null, value: unknown, data: boolean, enumerable: boolean }} Slot */
/** @typedef {{ __proto__?: null, list: boolean, plain: boolean, keys: PropertyKey[] | null,
 *   slots: Record<string, Slot> }} Shape */

/** Canonical JSON text for a caller's value, each of its objects read once as own data; a value that is not plain
 * JSON data, a cycle, a value nested past DEPTH or a call past STEPS reads is refused with its path.
 * @param {unknown} root @returns {string} */
export function canonicalJSON(root) {
  /** @type {WeakMap<object, Shape | null>} */ const shapes = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a walk, and it is never thrown inside a trap's reach.
  const budget = { __proto__: null, steps: 0, stop: { __proto__: null, path: '' } };

  /** @param {number} count @param {string} path */
  function charge(count, path) {
    budget.steps += count;
    if (budget.steps > STEPS) {
      budget.stop.path = path;
      throw budget.stop;
    }
  }
  /** @param {object} value @returns {Shape | null} */
  function shapeOf(value) {
    const known = apply(weakGet, shapes, [value]);
    if (known !== undefined) return known;
    /** @type {Shape | null} */ let shape = null;
    try {
      const list = apply(isArray, undefined, [value]), proto = apply(protoOf, undefined, [value]);
      shape = { __proto__: null, list, plain: list ? proto === ARRAY : proto === OBJECT || proto === null,
        keys: null, slots: create(null) };
    } catch {
      shape = null;
    }
    apply(weakSet, shapes, [value, shape]);
    return shape;
  }
  /** @param {object} value @param {Shape} shape @param {string} path @returns {PropertyKey[]} */
  function keysOf(value, shape, path) {
    if (shape.keys !== null) return shape.keys;
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      return invalid(`${path} must be plain JSON data`);
    }
    shape.keys = keys;
    return keys;
  }
  /** @param {object} value @param {Shape} shape @param {string} key @param {string} path @returns {Slot} */
  function slot(value, shape, key, path) {
    if (apply(hasOwn, undefined, [shape.slots, key])) return shape.slots[key];
    /** @type {Slot} */ let read;
    try {
      const entry = apply(describe, undefined, [value, key]);
      const data = entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);
      read = entry === undefined ? MISSING : { __proto__: null, value: data ? entry.value : undefined, data,
        enumerable: entry.enumerable === true };
    } catch {
      return invalid(`${path} needs enumerable data properties`);
    }
    put(shape.slots, key, read);
    return read;
  }
  /** An own enumerable data member's value, else a refusal at `at`. @param {object} value @param {Shape} shape
   * @param {string} key @param {string} at */
  function member(value, shape, key, at) {
    const read = slot(value, shape, key, at);
    if (read === MISSING || !read.data || !read.enumerable) invalid(`${at} needs enumerable data properties`);
    return read.value;
  }
  /** @param {object} value @param {Shape} shape @param {PropertyKey[]} keys @param {string} path @param {number} depth
   * @param {Scope | null} scope */
  function listOf(value, shape, keys, path, depth, scope) {
    let named = false;
    for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') named = true;
    const read = named ? slot(value, shape, 'length', path) : MISSING;
    const length = read === MISSING || !read.data ? -1 : read.value;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
      || keys.length !== length + 1) invalid(`${path} must be a dense JSON array`);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== 'length' && indexIn(keys[i], length) < 0) invalid(`${path} must be a dense JSON array`);
    }
    let out = '';
    for (let index = 0; index < length; index++) {
      const at = `${path}[${index}]`, item = member(value, shape, `${index}`, at);
      out += `${index ? ',' : ''}${visit(item, at, depth + 1, step(scope, index))}`;
    }
    return `[${out}]`;
  }
  /** Members in string order, so integer-like keys also follow it. `blocks` sorts before `layout`, so a section's
   * block ids are known before its places are read.
   * @param {object} value @param {Shape} shape @param {PropertyKey[]} keys @param {string} path @param {number} depth
   * @param {Scope | null} scope */
  function recordOf(value, shape, keys, path, depth, scope) {
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') invalid(`${path} needs string keys`);
      put(names, i, key);
    }
    apply(sort, names, [(/** @type {string} */ a, /** @type {string} */ b) => a < b ? -1 : a > b ? 1 : 0]);
    const places = scope !== null && scope.at === PLACES_AT;
    /** @type {Record<string, true> | undefined} */ let ids;
    let out = '';
    for (let i = 0; i < names.length; i++) {
      const key = names[i];
      if (unsafe(key) && !(places && scope.ids && apply(hasOwn, undefined, [scope.ids, key]))) {
        invalid(`${path} contains an unsafe key`);
      }
      const at = `${path}.${key}`, item = member(value, shape, key, at);
      const json = visit(item, at, depth + 1, step(scope, key, ids));
      if (key === 'blocks' && scope !== null && scope.at === SECTION) ids = blockIds(json);
      out += `${i ? ',' : ''}${apply(stringify, undefined, [key])}:${json}`;
    }
    return `{${out}}`;
  }
  /** @param {unknown} value @param {string} path @param {number} depth @param {Scope | null} scope @returns {string} */
  function visit(value, path, depth, scope) {
    charge(1, path);
    if (depth > DEPTH) invalid(`${path} is nested too deeply`);
    if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || apply(isFinite, undefined, [value])) return apply(stringify, undefined, [value]);
    // A function, a callable proxy included, is refused here, before one of its traps can run.
    if (typeof value !== 'object') invalid(`${path} must be plain JSON data`);
    const object = /** @type {object} */ (value), shape = shapeOf(object);
    if (shape === null || !shape.plain) invalid(`${path} must be plain JSON data`);
    if (apply(weakGet, open, [object]) === true) invalid(`${path} contains a cycle`);
    if (depth >= DEPTH) invalid(`${path} is nested too deeply`);
    const read = /** @type {Shape} */ (shape), keys = keysOf(object, read, path);
    charge(keys.length, path);
    apply(weakSet, open, [object, true]);
    const json = read.list ? listOf(object, read, keys, path, depth, scope)
      : recordOf(object, read, keys, path, depth, scope);
    apply(weakSet, open, [object, false]);
    return json;
  }

  try {
    return visit(root, 'snapshot', 0, { __proto__: null, at: 0, ids: undefined });
  } catch (error) {
    if (error === budget.stop) invalid(`${budget.stop.path} is over ${STEPS} reads`);
    throw error;
  }
}
