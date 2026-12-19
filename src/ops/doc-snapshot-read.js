// The canonical JSON text of a caller's document snapshot, read as own data beside page code that may replace a
// Reflect, Object, Array, Number, JSON or WeakMap member: each is taken here, at load, and called through the saved
// Reflect.apply. One reader serves one call. It reads an object's list kind, prototype, own keys and each key's
// descriptor once, into one WeakMap memo, so a subtree two members share is read once and written out twice. No
// getter, setter or toJSON runs, and a trap that throws is refused as data, with a TypeError of ours. A callable is
// never JSON data, so none of its traps fires. Every visit, memo hits and primitives included, and every own key
// is charged to the call's budget before anything is described, and depth is checked right after each charge.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedJSON = JSON;
const SavedWeakMap = WeakMap, SavedTypeError = TypeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, isArray = SavedArray.isArray, sort = SavedArray.prototype.sort;
const ARRAY = SavedArray.prototype, OBJECT = SavedObject.prototype, hasOwnSaved = SavedObject.hasOwn;
const isFinite = SavedNumber.isFinite, isInteger = SavedNumber.isInteger;
const stringify = SavedJSON.stringify, parseSaved = SavedJSON.parse;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 1000000;
/** How many objects deep a value may sit, as before: the 129th nested object is refused. */
export const DEPTH = 128;
const MAX_LENGTH = 0xffffffff;
// A place is keyed by its block's id, and a block id may be any string (src/model/migrate-section.js), so in a
// section the snapshot keeps at doc.sections[n] (docs/PAGE-SHAPE.md), a key of layout.frames.<frame>.places that is
// one of that section's block ids is data, __proto__ included. `#` is a list index, `*` any record key.
const PLACES = ['doc', 'sections', '#', 'layout', 'frames', '*', 'places'];
const SECTION = 3;

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @param {object} value @param {PropertyKey} key */
export const hasOwn = (value, key) => apply(hasOwnSaved, undefined, [value, key]);
/** JSON text parsed by the saved parse. @param {string} text @returns {unknown} */
export const parse = (text) => apply(parseSaved, undefined, [text]);
/** @param {string} message @returns {never} */
export function invalid(message) {
  throw construct(SavedTypeError, [`Invalid document snapshot: ${message}`]);
}
/** Whether a key could reach a prototype once written. @param {string} key */
const unsafe = (key) => key === '__proto__' || key === 'constructor' || key === 'prototype';

/** @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** @typedef {{ __proto__?: null, at: number, ids: Record<string, true> | undefined }} Scope */
/** @typedef {{ __proto__?: null, data: boolean, value: unknown }} Slot */
/** @typedef {{ __proto__?: null, plain: boolean, list: boolean, keys: string[] | null, count: number,
 *   length: number, slots: Record<string, Slot>, open: boolean, height: number }} Entry */

/** The scope one member further on the path to a section's places, or null off it.
 * @param {Scope | null} scope @param {string | number} member @param {Record<string, true>} [ids] */
function step(scope, member, ids) {
  const want = scope !== null && scope.at < PLACES.length ? PLACES[scope.at] : undefined;
  const on = want === '#' ? typeof member === 'number' : want === '*' ? typeof member === 'string' : want === member;
  if (!scope || want === undefined || !on) return null;
  return { __proto__: null, at: scope.at + 1, ids: scope.at === SECTION ? ids : scope.ids };
}

/** A section's string block ids, from the JSON its checked blocks became, never from the input again.
 * @param {string} json */
function blockIds(json) {
  const blocks = parse(json);
  /** @type {Record<string, true>} */ const ids = { __proto__: null };
  if (!apply(isArray, undefined, [blocks])) return ids;
  const list = /** @type {unknown[]} */ (blocks);
  for (let i = 0; i < list.length; i++) {
    const block = list[i];
    if (block === null || typeof block !== 'object' || apply(isArray, undefined, [block])) continue;
    const id = hasOwn(block, 'id') ? /** @type {Record<string, unknown>} */ (block).id : undefined;
    if (typeof id === 'string') put(ids, id, true);
  }
  return ids;
}

/** Canonical JSON for `value`, keys in string order, read through one reader for this call. A caller's value gets
 * STEPS reads; our own parsed copy, already bounded by its text, passes Infinity. @param {unknown} value
 * @param {number} [limit] @returns {string} */
export function canonicalJSON(value, limit = STEPS) {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a read, and no trap's catch can meet it.
  const budget = { __proto__: null, steps: 0, free: 0, height: -1, stop: { __proto__: null } };

  /** @param {number} count @param {number} depth @param {string} path */
  function charge(count, depth, path) {
    budget.steps += count;
    if (budget.steps > limit && budget.free === 0) throw budget.stop;
    if (depth > DEPTH) invalid(`${path} is nested too deeply`);
  }
  /** @param {object} object @param {string} key @param {string} path @returns {unknown} */
  function slot(object, key, path, /** @type {Entry} */ entry) {
    let found = entry.slots[key];
    if (found === undefined) {
      found = { __proto__: null, data: false, value: undefined };
      try {
        const own = apply(describe, undefined, [object, key]);
        if (own !== undefined && own.enumerable === true && hasOwn(own, 'value')) {
          found.data = true;
          found.value = own.value;
        }
      } catch {
        found.data = false;
      }
      put(entry.slots, key, found);
    }
    if (!found.data) invalid(`${path} needs enumerable data properties`);
    return found.value;
  }
  /** @param {object} object @param {string} path @returns {Entry} */
  function first(object, path) {
    /** @type {Entry} */ const entry = { __proto__: null, plain: false, list: false, keys: null, count: 0,
      length: 0, slots: { __proto__: null }, open: false, height: -1 };
    apply(weakSet, memo, [object, entry]);
    try {
      entry.list = apply(isArray, undefined, [object]);
      const proto = apply(protoOf, undefined, [object]);
      entry.plain = entry.list ? proto === ARRAY : proto === OBJECT || proto === null;
    } catch {
      entry.plain = false;
    }
    if (!entry.plain) invalid(`${path} must be plain JSON data`);
    return entry;
  }
  /** Own keys, read once, charged on every visit. @param {object} object @param {Entry} entry @param {number} depth
   * @param {string} path */
  function keysOf(object, entry, depth, path) {
    if (entry.keys !== null) {
      charge(entry.count, depth, path);
      return entry.keys;
    }
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = apply(ownKeys, undefined, [object]);
    } catch {
      return invalid(`${path} must be plain JSON data`);
    }
    charge(keys.length, depth, path);
    /** @type {string[]} */ const copy = [];
    if (entry.list) {
      let named = false;
      for (let i = 0; i < keys.length; i++) {
        if (keys[i] === 'length') named = true;
        else if (indexOf(keys[i]) < 0) invalid(`${path} must be a dense JSON array`);
      }
      const length = named ? slotLength(object) : undefined;
      if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
        || keys.length !== length + 1) invalid(`${path} must be a dense JSON array`);
      for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexOf(keys[i]) >= length) {
        invalid(`${path} must be a dense JSON array`);
      }
      entry.length = length;
    } else {
      for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') invalid(`${path} needs string keys`);
      for (let i = 0; i < keys.length; i++) put(copy, i, keys[i]);
      apply(sort, copy, []);
    }
    entry.count = keys.length;
    entry.keys = copy;
    return copy;
  }
  /** @param {object} object */
  function slotLength(object) {
    try {
      const own = apply(describe, undefined, [object, 'length']);
      return own !== undefined && hasOwn(own, 'value') ? own.value : undefined;
    } catch {
      return undefined;
    }
  }
  /** @param {unknown} value @param {string} path @param {number} depth @param {Scope | null} scope
   * @returns {string} */
  function walk(value, path, depth, scope) {
    charge(1, depth, path);
    budget.height = -1;
    if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && apply(isFinite, undefined, [value]))) {
      return apply(stringify, undefined, [value]);
    }
    if (value === null || typeof value !== 'object') invalid(`${path} must be plain JSON data`);
    const object = /** @type {object} */ (value);
    const seen = apply(weakGet, memo, [object]);
    const entry = seen === undefined ? first(object, path) : seen;
    if (entry.open) invalid(`${path} contains a cycle`);
    if (depth >= DEPTH) invalid(`${path} is nested too deeply`);
    // A subtree read before, too tall to sit here, is walked again to name the same member, with no budget halt:
    // its first walk was charged in full, so this one reads no more.
    const deep = seen !== undefined && entry.height >= 0 && depth + entry.height >= DEPTH;
    if (deep) budget.free++;
    const keys = keysOf(object, entry, depth, path);
    entry.open = true;
    let json = '', height = 0;
    if (entry.list) {
      for (let i = 0; i < entry.length; i++) {
        const at = `${path}[${i}]`;
        json += `${i ? ',' : ''}${walk(slot(object, `${i}`, at, entry), at, depth + 1, step(scope, i))}`;
        if (budget.height + 1 > height) height = budget.height + 1;
      }
      json = `[${json}]`;
    } else {
      const places = scope !== null && scope.at === PLACES.length;
      /** @type {Record<string, true> | undefined} */ let ids;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (unsafe(key) && !(places && scope.ids !== undefined && hasOwn(scope.ids, key))) {
          invalid(`${path} contains an unsafe key`);
        }
        const at = `${path}.${key}`;
        const member = walk(slot(object, key, at, entry), at, depth + 1, step(scope, key, ids));
        if (budget.height + 1 > height) height = budget.height + 1;
        if (key === 'blocks' && scope !== null && scope.at === SECTION) ids = blockIds(member);
        json += `${i ? ',' : ''}${apply(stringify, undefined, [key])}:${member}`;
      }
      json = `{${json}}`;
    }
    if (deep) budget.free--;
    entry.open = false;
    entry.height = height;
    budget.height = height;
    return json;
  }
  try {
    return walk(value, 'snapshot', 0, { __proto__: null, at: 0, ids: undefined });
  } catch (error) {
    if (error === budget.stop) invalid(`snapshot is over ${STEPS} reads`);
    throw error;
  }
}
