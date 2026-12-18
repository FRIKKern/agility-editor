// What comment-anchors.js reads from comments, snapshots, ranges and changes, as own data, with every built-in it calls
// taken at load. Each object is read once per call: its own keys (symbols included) listed once and each key described
// once, into a raw snapshot kept in one WeakMap memo that every argument of the call shares, so an object handed twice
// (or aliased inside) is read once. A record snapshots onto a null prototype, so a planted Object.prototype member
// never supplies a value, and a getter never runs. A list reads only when its own `length` is a whole number from 0
// to 2^32 - 1 and its own keys are exactly that many index keys below it plus `length`, each one data: a hole, an
// extra or symbol key, an accessor or a lying length makes it no list. An object a trap makes unreadable (a revoked or
// throwing proxy) reads as neither. Every key listed and every value walked (primitives included) spends one step of
// the call's budget; a cycle, nesting past DEPTH or a spent budget is refused by name, never cut to an empty answer.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedString = String;
const SavedMap = Map, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet, SavedMath = Math;
const SavedTypeError = TypeError, SavedRangeError = RangeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const ownKeys = SavedReflect.ownKeys, describe = SavedReflect.getOwnPropertyDescriptor;
const hasOwn = SavedObject.hasOwn, create = SavedObject.create, freeze = SavedObject.freeze;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isSafeInteger = SavedNumber.isSafeInteger;
const mathMax = SavedMath.max, mathMin = SavedMath.min, mapGet = SavedMap.prototype.get;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;
const setAdd = SavedWeakSet.prototype.add, setHas = SavedWeakSet.prototype.has;
const setDelete = SavedWeakSet.prototype.delete;
const slice = SavedString.prototype.slice, indexOf = SavedString.prototype.indexOf;
const charCodeAt = SavedString.prototype.charCodeAt;

/** How many keys and values one call may read before it is refused. */
export const STEPS = 1000000;
/** How deep a walk over comment data or blocks may nest before it is refused. */
export const DEPTH = 512;

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ items: unknown[] | null, data: Data | null }} Snapshot */

/** An empty record with no prototype, shared and frozen. @type {Data} */
export const EMPTY = freeze(create(null));

/** A fresh record with no prototype. @template [T=unknown] @returns {Record<string, T>} */
export const newRecord = () => apply(create, undefined, [null]);

/** Defines `value` at `key` as plain data: no prototype setter runs and an inherited `get` cannot make it mixed.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);

/** A TypeError, made by the saved constructor. @param {string} message @returns {TypeError} */
export const typeError = (message) => construct(SavedTypeError, [message]);
/** A RangeError, made by the saved constructor. @param {string} message @returns {RangeError} */
export const rangeError = (message) => construct(SavedRangeError, [message]);

/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text @param {string} part @param {number} from */
export const find = (text, part, from) => apply(indexOf, text, [part, from]);
/** @param {string} text @param {number} at */
export const code = (text, at) => apply(charCodeAt, text, [at]);
/** @param {number} a @param {number} b */
export const max = (a, b) => apply(mathMax, undefined, [a, b]);
/** @param {number} a @param {number} b */
export const min = (a, b) => apply(mathMin, undefined, [a, b]);
/** @param {unknown} value @returns {value is number} */
export const isSafe = (value) => apply(isSafeInteger, undefined, [value]);

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexKey(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);

/** The items of a list whose own keys and length agree exactly, else null.
 * @param {PropertyKey[]} keys @param {(PropertyDescriptor | undefined)[]} entries */
function listItems(keys, entries) {
  let at = -1, length = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  const size = at < 0 ? undefined : entries[at];
  if (size !== undefined && isData(size)) length = size.value;
  if (!isSafe(length) || length < 0 || length > 0xffffffff || keys.length !== length + 1) return null;
  /** @type {unknown[]} */ const items = [];
  let indexes = 0;
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexKey(keys[i]), entry = entries[i];
    if (index < 0 || index >= length || entry === undefined || !isData(entry)) return null;
    put(items, index, entry.value);
    indexes++;
  }
  return indexes === length ? items : null;
}

/** A snapshot with no prototype. @param {unknown[] | null} items @param {Data | null} data @returns {Snapshot} */
const shot = (items, data) => /** @type {Snapshot} */ ({ __proto__: null, items, data });

/** A per-call reader: each object read once into its snapshot, shared by every argument of the call, with one step
 * budget for every key listed and every value walked. */
export function reader() {
  /** @type {WeakMap<object, Snapshot>} */ const memo = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, unknown>} */ const copies = construct(SavedWeakMap, []);
  /** @type {WeakSet<object>} */ const open = construct(SavedWeakSet, []);
  let steps = 0, spent = false;

  /** Spends `count` steps, or refuses the call once the budget is gone. @param {number} count */
  function spend(count) {
    steps += count;
    if (steps <= STEPS) return;
    spent = true;
    throw rangeError(`Comment data needs more than ${STEPS} read steps`);
  }

  /** One object's own keys and descriptors, each read once; neither for a revoked proxy or a throwing trap. A spent
   * budget is not a trap's error, so it leaves the catch as the refusal it is. @param {object} value */
  function snapshot(value) {
    try {
      const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
      spend(1 + keys.length);
      /** @type {(PropertyDescriptor | undefined)[]} */ const entries = [];
      for (let i = 0; i < keys.length; i++) put(entries, i, apply(describe, undefined, [value, keys[i]]));
      if (list) return shot(listItems(keys, entries), null);
      const data = newRecord();
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i], entry = entries[i];
        if (typeof key === 'string' && entry !== undefined && entry.enumerable === true && isData(entry))
          put(data, key, entry.value);
      }
      return shot(null, data);
    } catch (error) {
      if (spent) throw error;
      return shot(null, null);
    }
  }

  /** @param {unknown} value @returns {Snapshot | null} */
  function read(value) {
    if (value === null || typeof value !== 'object') return null;
    if (apply(weakHas, memo, [value])) return apply(weakGet, memo, [value]);
    const found = snapshot(value);
    apply(weakSet, memo, [value, found]);
    return found;
  }

  /** Enters `value` on the walk, refusing a cycle or nesting past DEPTH. @param {object} value @param {number} depth */
  function enter(value, depth) {
    if (depth > DEPTH) throw rangeError(`Comment data nests deeper than ${DEPTH} levels`);
    if (apply(setHas, open, [value])) throw rangeError('Comment data contains a cycle');
    apply(setAdd, open, [value]);
  }
  /** @param {object} value */
  const leave = (value) => { apply(setDelete, open, [value]); };

  /** A list's items, or null for anything that is not exactly a list. @param {unknown} value */
  const list = (value) => read(value)?.items ?? null;
  /** A record's own data, or null for a list, a primitive or an unreadable object. @param {unknown} value */
  const data = (value) => read(value)?.data ?? null;
  /** A record's own data, or EMPTY. @param {unknown} value @returns {Data} */
  const record = (value) => data(value) ?? EMPTY;

  /** The logical text of a value: a string, a list's texts, a document's blocks by line, or a node's text.
   * @param {unknown} value @param {number} [depth] @returns {string} */
  function plainText(value, depth = 0) {
    spend(1);
    if (typeof value === 'string') return value;
    const items = list(value), fields = items === null ? data(value) : null;
    if (items === null && fields === null) return '';
    const node = /** @type {object} */ (value);
    enter(node, depth);
    let text = '';
    const blocks = fields === null ? null : list(fields.blocks);
    if (items !== null) for (let i = 0; i < items.length; i++) text += plainText(items[i], depth + 1);
    else if (blocks !== null) {
      enter(/** @type {object} */ (fields.blocks), depth + 1);
      for (let i = 0; i < blocks.length; i++) text += (i ? '\n' : '') + plainText(blocks[i], depth + 2);
      leave(/** @type {object} */ (fields.blocks));
    } else if (fields !== null) text = plainText(fields.text ?? fields.content, depth + 1);
    leave(node);
    return text;
  }

  /** A deep copy of comment data as ordinary objects and arrays, from own data only; an alias stays one copy.
   * @param {unknown} value @param {number} [depth] @returns {unknown} */
  function copy(value, depth = 0) {
    spend(1);
    if (typeof value === 'function' || typeof value === 'symbol') throw typeError('Comment data must be plain data');
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakHas, copies, [value])) return apply(weakGet, copies, [value]);
    const items = list(value), fields = items === null ? data(value) : null;
    if (items === null && fields === null) throw typeError('Comment data must be readable own data');
    enter(value, depth);
    /** @type {unknown[] | Data} */ const to = items === null ? {} : [];
    if (items !== null) for (let i = 0; i < items.length; i++) put(to, i, copy(items[i], depth + 1));
    else {
      const keys = apply(ownKeys, undefined, [fields]);
      for (let i = 0; i < keys.length; i++) put(to, keys[i], copy(fields[/** @type {string} */ (keys[i])], depth + 1));
    }
    leave(value);
    apply(weakSet, copies, [value, to]);
    return to;
  }

  /** The value a Map holds at `key`, by the saved get; undefined when there is no map. @param {unknown} map
   * @param {unknown} key */
  function mapValue(map, key) {
    if (map === undefined || map === null) return undefined;
    spend(1);
    try {
      return apply(mapGet, map, [key]);
    } catch {
      throw typeError('Comment lineage and edits need to be Maps');
    }
  }

  return { list, data, record, plainText, copy, mapValue, spend };
}

/** @typedef {ReturnType<typeof reader>} Reader */
