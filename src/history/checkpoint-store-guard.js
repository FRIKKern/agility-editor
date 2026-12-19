// Stage 1 checks lean on src/model/binding.js, src/model/place.js and src/ops/portable-envelope.js, and some of
// those call built-ins live: an iterator, String.prototype.trim, Map.prototype.get, URL.canParse. A page that
// replaced one could let an invalid binding or an empty image source through, and one that added a member, such as
// Object.prototype[Symbol.iterator], could change what Array.from or `in` sees. So every member those built-ins had at
// load is described once here, and before each Stage 1 check it is described again and each built-in's keys counted:
// one replaced, removed or added refuses the check rather than trusting its answer. Only saved built-ins run; an
// accessor is compared by its functions, never called.

const describe = Reflect.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf;
const hasOwn = Object.hasOwn, same = Object.is, SavedSymbol = Symbol;
const iteratorOf = (/** @type {Iterable<unknown>} */ value) => protoOf(value[SavedSymbol.iterator]());
const arrayIterator = iteratorOf([]), GLOBAL = globalThis;

/** The built-ins whose members are pinned: constructors, prototypes, iterators and namespaces. */
const TARGETS = [GLOBAL, Object, Object.prototype, Function.prototype, Array, Array.prototype, arrayIterator,
  protoOf(arrayIterator), Map, Map.prototype, iteratorOf(new Map()), Set, Set.prototype, iteratorOf(new Set()),
  WeakMap.prototype, WeakSet.prototype, String, String.prototype, iteratorOf(''), Number, Number.prototype,
  Boolean.prototype, Symbol, RegExp, RegExp.prototype, JSON, Math, Reflect, Error.prototype, TypeError.prototype,
  URL, URL.prototype];
const FIELDS = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'];

/** One field of a descriptor, own only, so a planted Object.prototype member reads as absent.
 * @param {PropertyDescriptor | undefined} entry @param {string} field @returns {unknown} */
const part = (entry, field) => entry !== undefined && hasOwn(entry, field)
  ? /** @type {Record<string, unknown>} */ (entry)[field] : undefined;

/** Every member as it was at load: [target, key, the six descriptor fields]. Global members that are no built-in
 * a check calls (a page's own variables) are left out. @type {[object, PropertyKey, unknown[]][]} */
const pinned = [];
const BUILT_INS = ['Object', 'Array', 'Map', 'Set', 'WeakMap', 'WeakSet', 'String', 'Number', 'Boolean', 'Symbol',
  'RegExp', 'JSON', 'Math', 'Reflect', 'Error', 'TypeError', 'RangeError', 'parseInt', 'isFinite', 'isNaN', 'URL'];
/** How many own keys each built-in had at load, so one added since is seen; the global object is left out, as a
 * page's own variables live there. @type {number[]} */
const counts = [];
for (let t = 0; t < TARGETS.length; t++) {
  const target = TARGETS[t], keys = target === GLOBAL ? BUILT_INS : ownKeys(target);
  counts[t] = target === GLOBAL ? -1 : keys.length;
  for (let k = 0; k < keys.length; k++) {
    const entry = describe(target, keys[k]);
    /** @type {unknown[]} */ const fields = [];
    for (let f = 0; f < FIELDS.length; f++) fields[f] = part(entry, FIELDS[f]);
    pinned[pinned.length] = [target, keys[k], fields];
  }
}

/** Whether every pinned member is still the one taken at load, and no built-in gained one. */
export function builtInsIntact() {
  for (let t = 0; t < TARGETS.length; t++) if (counts[t] >= 0 && ownKeys(TARGETS[t]).length !== counts[t]) return false;
  for (let i = 0; i < pinned.length; i++) {
    const entry = describe(pinned[i][0], pinned[i][1]), fields = pinned[i][2];
    if (entry === undefined) return false;
    for (let f = 0; f < FIELDS.length; f++) if (!same(part(entry, FIELDS[f]), fields[f])) return false;
  }
  return true;
}
