// What field-autocomplete.js reads from a caller's document, context and choice: own data only, with every built-in
// taken at load. One reader serves one call, and one WeakMap memo holds what it has asked each object: whether it is a
// list, its own keys, and each key's descriptor. So an object met twice (a document passed as the context too, one
// field listed twice) is asked each question once. A getter never runs: an accessor, or a key a trap would not
// describe, reads as UNREAD and never as a value. An object a trap makes unreadable (a revoked or throwing proxy) is
// no object. A list is read only when its own `length` is a whole number from 0 to 2^32 - 1 and each own key is
// `length` or an index below it, all checked before any item is described; holes are skipped. Every value met, every
// own key listed and every key described counts one step against STEPS, and reads nest at most DEPTH deep: past
// either, the call refuses with a RangeError of ours, never a partial answer.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedSymbol = Symbol;
const SavedWeakMap = WeakMap, SavedRangeError = RangeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, sort = SavedArray.prototype.sort, isInteger = SavedNumber.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values, own keys and descriptors one call may read from its caller. */
export const STEPS = 100000;
/** How deep one call's reads may nest: a document's fields' entries' values sit at depth 3. */
export const DEPTH = 8;
/** An accessor's value, or one a trap would not give: named, never read. */
export const UNREAD = SavedSymbol('unread');

const MAX_LENGTH = 0xffffffff;

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** @typedef {{ value: object, list: boolean, keys: PropertyKey[] | null | undefined,
 *   entries: Record<string, { value: unknown } | null | undefined> }} Node */

/** A reader for one call: its memo, its step count and its own stop, thrown only by this call and caught by `run`. */
function reader() {
  /** @type {WeakMap<object, Node | null>} */ const nodes = construct(SavedWeakMap, []);
  const stop = { __proto__: null, message: '' };
  let steps = 0;
  /** @param {string} message @returns {never} */
  function halt(message) {
    stop.message = `field autocomplete: ${message}`;
    throw stop;
  }
  /** @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) halt(`the input is over ${STEPS} reads`);
  }
  /** One visit: a step, the depth, then the object's node, or null for a primitive or an unreadable object.
   * @param {unknown} value @param {number} depth @returns {Node | null} */
  function visit(value, depth) {
    charge(1);
    if (depth > DEPTH) halt(`the input nests over ${DEPTH} deep`);
    if (value === null || typeof value !== 'object') return null;
    const known = apply(weakGet, nodes, [value]);
    if (known !== undefined) return known;
    /** @type {Node | null} */ let node = null;
    try {
      node = /** @type {Node} */ ({ __proto__: null, value, list: apply(isArray, undefined, [value]), keys: undefined,
        entries: create(null) });
    } catch {
      node = null;
    }
    apply(weakSet, nodes, [value, node]);
    return node;
  }
  /** The node's own keys, listed once and charged before any is described. @param {Node} node */
  function keysOf(node) {
    if (node.keys === undefined) {
      try {
        node.keys = apply(ownKeys, undefined, [node.value]);
      } catch {
        node.keys = null;
      }
      if (node.keys !== null) charge(node.keys.length);
    }
    return node.keys;
  }
  /** The key's own data, described once: `{ value }`, null for an accessor or a refused key, undefined if absent.
   * @param {Node} node @param {string} key */
  function entryOf(node, key) {
    if (apply(hasOwn, undefined, [node.entries, key])) return node.entries[key];
    charge(1);
    /** @type {{ value: unknown } | null | undefined} */ let entry = null;
    try {
      const found = apply(describe, undefined, [node.value, key]);
      const data = found !== undefined && apply(hasOwn, undefined, [found, 'value']);
      entry = found === undefined ? undefined
        : data ? /** @type {{ value: unknown }} */ ({ __proto__: null, value: found.value }) : null;
    } catch {
      entry = null;
    }
    put(node.entries, key, entry);
    return entry;
  }
  /** @param {{ value: unknown } | null | undefined} entry */
  const valueOf = (entry) => entry === undefined ? undefined : entry === null ? UNREAD : entry.value;
  return {
    stop,
    /** Whether the value is a readable object that is no list. @param {unknown} value @param {number} depth */
    isRecord(value, depth) {
      const node = visit(value, depth);
      return node !== null && !node.list;
    },
    /** An own key's value: UNREAD for an accessor, undefined if absent or `value` is no readable record.
     * @param {unknown} value @param {string} key @param {number} depth @returns {unknown} */
    field(value, key, depth) {
      const node = visit(value, depth);
      return node === null || node.list ? undefined : valueOf(entryOf(node, key));
    },
    /** A record's own string keys, or null for anything else. @param {unknown} value @param {number} depth */
    names(value, depth) {
      const node = visit(value, depth), keys = node === null || node.list ? null : keysOf(node);
      if (keys === null) return null;
      /** @type {string[]} */ const out = [];
      for (let i = 0; i < keys.length; i++) if (typeof keys[i] === 'string') put(out, out.length, keys[i]);
      return out;
    },
    /** A list's own items in index order, holes skipped and an accessor item UNREAD; null for anything else.
     * @param {unknown} value @param {number} depth @returns {unknown[] | null} */
    list(value, depth) {
      const node = visit(value, depth), keys = node === null || !node.list ? null : keysOf(node);
      if (node === null || keys === null) return null;
      const length = valueOf(entryOf(node, 'length'));
      if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH)
        return null;
      /** @type {number[]} */ const indexes = [];
      for (let i = 0; i < keys.length; i++) {
        if (keys[i] === 'length') continue;
        const index = indexOf(keys[i]);
        if (index < 0 || index >= length) return null;
        put(indexes, indexes.length, index);
      }
      apply(sort, indexes, [(/** @type {number} */ a, /** @type {number} */ b) => a - b]);
      /** @type {unknown[]} */ const items = [];
      for (let i = 0; i < indexes.length; i++) put(items, i, valueOf(entryOf(node, `${indexes[i]}`)));
      return items;
    },
  };
}

/** @typedef {ReturnType<typeof reader>} Reader */

/** Runs `body` with a fresh reader; that reader's stop leaves as a RangeError of ours, anything else as it was.
 * @template T @param {(r: Reader) => T} body @returns {T} */
export function run(body) {
  const r = reader();
  try {
    return body(r);
  } catch (error) {
    if (error === r.stop) throw construct(SavedRangeError, [r.stop.message]);
    throw error;
  }
}
