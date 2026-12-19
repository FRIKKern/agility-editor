// Stage 1 checks lean on src/model/binding.js, src/model/place.js and src/ops/portable-envelope.js, and some of
// those call built-ins live: an iterator, String.prototype.trim, Map.prototype.get. A page that replaced one could
// let an invalid binding or an empty image source through. So every member those built-ins had at load is described
// once here, and before each Stage 1 check it is described again: one replaced or removed refuses the check rather
// than trusting its answer. Only saved built-ins run; an accessor is compared by its functions, never called.

const describe = Reflect.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf;
const hasOwn = Object.hasOwn, same = Object.is, SavedSymbol = Symbol;
const iteratorOf = (/** @type {Iterable<unknown>} */ value) => protoOf(value[SavedSymbol.iterator]());
const arrayIterator = iteratorOf([]), GLOBAL = globalThis;

/** The built-ins whose members are pinned: constructors, prototypes, iterators and namespaces. */
const TARGETS = [GLOBAL, Object, Object.prototype, Function.prototype, Array, Array.prototype, arrayIterator,
  protoOf(arrayIterator), Map, Map.prototype, iteratorOf(new Map()), Set, Set.prototype, iteratorOf(new Set()),
  WeakMap.prototype, WeakSet.prototype, String, String.prototype, iteratorOf(''), Number, Number.prototype,
  Boolean.prototype, Symbol, RegExp, RegExp.prototype, JSON, Math, Reflect, Error.prototype, TypeError.prototype];
const FIELDS = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'];

/** One field of a descriptor, own only, so a planted Object.prototype member reads as absent.
 * @param {PropertyDescriptor | undefined} entry @param {string} field @returns {unknown} */
const part = (entry, field) => entry !== undefined && hasOwn(entry, field)
  ? /** @type {Record<string, unknown>} */ (entry)[field] : undefined;

/** Every member as it was at load: [target, key, the six descriptor fields]. Global members that are no built-in
 * a check calls (a page's own variables) are left out. @type {[object, PropertyKey, unknown[]][]} */
const pinned = [];
const BUILT_INS = ['Object', 'Array', 'Map', 'Set', 'WeakMap', 'WeakSet', 'String', 'Number', 'Boolean', 'Symbol',
  'RegExp', 'JSON', 'Math', 'Reflect', 'Error', 'TypeError', 'RangeError', 'parseInt', 'isFinite', 'isNaN'];
for (let t = 0; t < TARGETS.length; t++) {
  const target = TARGETS[t], keys = target === GLOBAL ? BUILT_INS : ownKeys(target);
  for (let k = 0; k < keys.length; k++) {
    const entry = describe(target, keys[k]);
    /** @type {unknown[]} */ const fields = [];
    for (let f = 0; f < FIELDS.length; f++) fields[f] = part(entry, FIELDS[f]);
    pinned[pinned.length] = [target, keys[k], fields];
  }
}

/** Whether every pinned member is still the one taken at load. */
export function builtInsIntact() {
  for (let i = 0; i < pinned.length; i++) {
    const entry = describe(pinned[i][0], pinned[i][1]), fields = pinned[i][2];
    if (entry === undefined) return false;
    for (let f = 0; f < FIELDS.length; f++) if (!same(part(entry, FIELDS[f]), fields[f])) return false;
  }
  return true;
}
