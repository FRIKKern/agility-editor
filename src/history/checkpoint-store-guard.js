// Stage 1 checks lean on src/model/binding.js, src/model/place.js and src/ops/portable-envelope.js, and some of
// those call built-ins live: an iterator, String.prototype.trim, Map.prototype.get, URL.canParse. A page that
// replaced one could let an invalid binding or an empty image source through, and one that added a member, such as
// Object.prototype[Symbol.iterator], could change what Array.from or `in` sees. So every member those built-ins had at
// load is described once here, and before each Stage 1 check it is described again and each built-in's keys counted:
// one replaced, removed or added refuses the check rather than trusting its answer. Only saved built-ins run; an
// accessor is compared by its functions, never called.

// Everything here is taken from globalThis's own properties, never by name: a global `let URL` a script declared
// before this module loaded shadows the name but not the property, so the guard still loads and sees it below.
const GLOBAL = globalThis, G = /** @type {typeof globalThis} */ (GLOBAL);
const GReflect = G.Reflect, GObject = G.Object, GArray = G.Array, GMap = G.Map, GSet = G.Set, GString = G.String;
const describe = GReflect.getOwnPropertyDescriptor, ownKeys = GReflect.ownKeys, protoOf = GReflect.getPrototypeOf;
const hasOwn = GObject.hasOwn, same = GObject.is, iterator = G.Symbol.iterator;
/** The prototype of a fresh iterator over `value`. @param {Iterable<unknown>} value */
const iteratorOf = (value) => protoOf(value[iterator]());
const arrayIterator = iteratorOf(new GArray()), protoOrNull = (/** @type {unknown} */ ctor) =>
  ctor !== null && (typeof ctor === 'function' || typeof ctor === 'object') ? describe(ctor, 'prototype')?.value : null;

/** The built-ins whose members are pinned: constructors, prototypes, iterators and namespaces. One that is not an
 * object at load (a page removed it) is skipped here and is caught as changed by its global name below. */
const TARGETS = [GLOBAL, GObject, GObject.prototype, G.Function.prototype, GArray, GArray.prototype, arrayIterator,
  protoOf(arrayIterator), GMap, GMap.prototype, iteratorOf(new GMap()), GSet, GSet.prototype, iteratorOf(new GSet()),
  G.WeakMap.prototype, G.WeakSet.prototype, GString, GString.prototype, iteratorOf(GString('')), G.Number,
  G.Number.prototype, G.Boolean.prototype, G.Symbol, G.RegExp, G.RegExp.prototype, G.JSON, G.Math, GReflect,
  G.Error.prototype, G.TypeError.prototype, G.URL, protoOrNull(G.URL)];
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
  const target = TARGETS[t];
  if (target === null || (typeof target !== 'object' && typeof target !== 'function')) {
    counts[t] = -1;
    continue;
  }
  const keys = target === GLOBAL ? BUILT_INS : ownKeys(target);
  counts[t] = target === GLOBAL ? -1 : keys.length;
  for (let k = 0; k < keys.length; k++) {
    const entry = describe(target, keys[k]);
    /** @type {unknown[]} */ const fields = [];
    for (let f = 0; f < FIELDS.length; f++) fields[f] = part(entry, FIELDS[f]);
    pinned[pinned.length] = [target, keys[k], fields];
  }
}

/** The built-ins as the checked modules name them, live: a global `let URL` declared by a script shadows
 * globalThis.URL for every module, which a descriptor of globalThis never shows. In BUILT_INS order. A name still in
 * its temporal dead zone throws, and reads as changed. */
const live = () => [Object, Array, Map, Set, WeakMap, WeakSet, String, Number, Boolean, Symbol, RegExp, JSON, Math,
  Reflect, Error, TypeError, RangeError, parseInt, isFinite, isNaN, URL];

/** Whether each name still means what globalThis held at load. The global members are pinned first, in order. */
function namesIntact() {
  let names;
  try {
    names = live();
  } catch {
    return false;
  }
  for (let i = 0; i < BUILT_INS.length; i++) if (!same(names[i], pinned[i][2][0])) return false;
  return true;
}

/** Whether every pinned member is still the one taken at load, no built-in gained one, and every name a check
 * calls still means the built-in. */
export function builtInsIntact() {
  if (!namesIntact()) return false;
  for (let t = 0; t < TARGETS.length; t++) if (counts[t] >= 0 && ownKeys(TARGETS[t]).length !== counts[t]) return false;
  for (let i = 0; i < pinned.length; i++) {
    const entry = describe(pinned[i][0], pinned[i][1]), fields = pinned[i][2];
    if (entry === undefined) return false;
    for (let f = 0; f < FIELDS.length; f++) if (!same(part(entry, FIELDS[f]), fields[f])) return false;
  }
  return true;
}
