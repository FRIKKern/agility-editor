// What doc-flow.js reads from its caller, as own data, beside page code that may replace a Reflect, Object, Array,
// Number or WeakMap member: each is taken here, at load, and called through the saved Reflect.apply.
// One reader serves one call. Every argument of that call is copied through one WeakMap memo: an object's list kind,
// prototype and own keys are read once and each own key is described once, into a copy on a null prototype (a record)
// or into a dense list of our own. No getter, setter or prototype member runs. An accessor, a hole, an extra key, a
// lying length, a prototype other than Object's or Array's (or none), a symbol and an object a trap makes unreadable
// (a revoked or throwing proxy) refuse the call with the code of the argument it sits in; the memo keeps that refusal,
// so the object is never read again. A callable is refused before any of its traps fires.
// Every visit, primitives and memo hits included, is charged to this call's own budget, and every own key is charged
// before any key is described. A memo hit charges the whole read again and the levels it read below itself, so a value
// met twice costs what reading it twice would, and a fresh read and a memo hit agree at the depth cap. A cycle reads as
// deeper than the cap. Only this call's stop ends a read, and no trap's catch can meet it.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 500000;
/** How deep a value may sit below an argument. */
export const DEPTH = 128;
/** The largest length a list may have. */
const MAX_LENGTH = 0xffffffff;
/** What a key with no own descriptor reads as, apart from an own data property whose value is undefined. */
const MISSING = SavedSymbol('missing');
/** What a key reads as when it is an accessor, or when a trap throws on its descriptor. */
const ACCESSOR = SavedSymbol('accessor'), UNREADABLE = SavedSymbol('unreadable');
/** What a key that is not enumerable reads as: skipped, as a copy of plain data skips it. */
const HIDDEN = SavedSymbol('hidden');

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** The own value at `key`, read by the saved describe. @param {object} value @param {PropertyKey} key */
function own(value, key) {
  try {
    const slot = apply(describe, undefined, [value, key]);
    if (slot === undefined) return MISSING;
    if (!apply(hasOwn, undefined, [slot, 'value'])) return ACCESSOR;
    return slot.enumerable === true || key === 'length' ? slot.value : HIDDEN;
  } catch {
    return UNREADABLE;
  }
}

/** @typedef {{ copy: unknown, height: number, weight: number, fail: string, slots: Record<string, unknown> }} Entry */

/** A per-call reader: `read` copies one argument; `visit` and `charge` bill this call's budget. */
export function reader() {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, steps: 0, height: 0, stop: { __proto__: null, code: '', message: '' } };

  /** @param {string} code @param {string} message @returns {never} */
  function halt(code, message) {
    budget.stop.code = code;
    budget.stop.message = message;
    throw budget.stop;
  }
  /** Charges `count` reads and halts past STEPS. @param {number} count @param {string} code */
  function charge(count, code) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(code, `the flow input is over ${STEPS} reads`);
  }
  /** Halts when a value `below` levels under `depth` sits past DEPTH. @param {number} depth @param {number} below
   * @param {string} code */
  function deep(depth, below, code) {
    if (depth + below > DEPTH) halt(code, `the flow input nests over ${DEPTH} deep`);
  }
  /** Charges one visit at `depth`, then checks the depth, before anything about the value is looked at.
   * @param {number} depth @param {string} code */
  function visit(depth, code) {
    charge(1, code);
    deep(depth, 0, code);
  }
  /** Each own key of an object is described once: by a field read or by its copy, whichever comes first.
   * @param {object} value @param {Entry} found @param {string} key */
  function slot(value, found, key) {
    if (!apply(hasOwn, undefined, [found.slots, key])) put(found.slots, key, own(value, key));
    return found.slots[key];
  }
  /** @param {object} value @returns {Entry} */
  function entry(value) {
    /** @type {Entry | undefined} */ let found = apply(weakGet, memo, [value]);
    if (found === undefined) {
      found = /** @type {Entry} */ ({ __proto__: null, copy: undefined, height: Infinity, weight: 0, fail: '',
        slots: create(null) });
      apply(weakSet, memo, [value, found]);
    }
    return found;
  }
  /** @param {Entry} found @param {string} code @param {string} why @returns {never} */
  function fail(found, code, why) {
    found.fail = why;
    return halt(code, why);
  }
  /** @param {object} value @param {Entry} found @param {PropertyKey[]} keys @param {number} depth
   * @param {string} code */
  function fillList(value, found, keys, depth, code) {
    let named = false;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === 'length') named = true;
      else if (indexOf(keys[i]) < 0) fail(found, code, 'a list has a key that is not an index');
    }
    const length = named ? slot(value, found, 'length') : MISSING;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH) {
      fail(found, code, 'a list has no whole length');
    }
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== 'length' && indexOf(keys[i]) >= length) fail(found, code, 'a list has an index past its length');
    }
    if (keys.length !== length + 1) fail(found, code, 'a list has a hole');
    /** @type {unknown[]} */ const copy = construct(SavedArray, []);
    found.copy = copy;
    let height = 0;
    for (let index = 0; index < length; index++) {
      const item = slot(value, found, `${index}`);
      if (item === MISSING || item === ACCESSOR || item === UNREADABLE || item === HIDDEN) {
        fail(found, code, 'a list item is not plain data');
      }
      put(copy, index, copyOf(item, depth + 1, code));
      if (budget.height + 1 > height) height = budget.height + 1;
    }
    return height;
  }
  /** @param {object} value @param {Entry} found @param {PropertyKey[]} keys @param {number} depth
   * @param {string} code */
  function fillRecord(value, found, keys, depth, code) {
    /** @type {Record<string, unknown>} */ const copy = create(null);
    found.copy = copy;
    let height = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') fail(found, code, 'a record has a symbol key');
      const field = slot(value, found, key);
      if (field === MISSING || field === HIDDEN) continue;
      if (field === ACCESSOR || field === UNREADABLE) fail(found, code, 'a record field is not plain data');
      put(copy, key, copyOf(field, depth + 1, code));
      if (budget.height + 1 > height) height = budget.height + 1;
    }
    return height;
  }
  /** A copy of `value` at `depth`; leaves budget.height at the levels it read below itself.
   * @param {unknown} value @param {number} depth @param {string} code @returns {unknown} */
  function copyOf(value, depth, code) {
    visit(depth, code);
    budget.height = 0;
    if (typeof value === 'function') halt(code, 'a function is not data');
    if (typeof value === 'symbol') halt(code, 'a symbol is not data');
    if (value === null || typeof value !== 'object') return value;
    const found = entry(value);
    if (found.fail) halt(code, found.fail);
    if (found.copy !== undefined) {
      charge(found.weight, code);
      deep(depth, found.height, code);
      budget.height = found.height;
      return found.copy;
    }
    found.height = Infinity;
    const start = budget.steps;
    /** @type {boolean} */ let list;
    /** @type {object | null} */ let proto;
    /** @type {PropertyKey[]} */ let keys;
    try {
      list = apply(isArray, undefined, [value]);
      proto = apply(protoOf, undefined, [value]);
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      return fail(found, code, 'an object is unreadable');
    }
    charge(keys.length, code);
    if (proto !== null && proto !== (list ? ARRAY : OBJECT)) fail(found, code, 'an object is not plain data');
    const height = list ? fillList(value, found, keys, depth, code) : fillRecord(value, found, keys, depth, code);
    found.height = height;
    found.weight = budget.steps - start;
    budget.height = height;
    return found.copy;
  }
  return {
    /** A copy of one argument, its refusals carrying `code`. @param {unknown} value @param {string} code */
    read: (value, code) => copyOf(value, 0, code),
    /** A copy of one own field of an options argument, the rest of it never read. @param {unknown} value
     * @param {string} key @param {string} code */
    field(value, key, code) {
      visit(0, code);
      if (typeof value === 'function') halt(code, 'a function is not data');
      if (value === null || typeof value !== 'object') return undefined;
      const found = entry(value);
      if (found.fail) halt(code, found.fail);
      charge(1, code);
      const field = slot(value, found, key);
      if (field === ACCESSOR || field === UNREADABLE) halt(code, 'an option is not plain data');
      return field === MISSING || field === HIDDEN ? undefined : copyOf(field, 1, code);
    },
    visit,
    charge,
    /** Whether `error` is this call's own stop. @param {unknown} error */
    stopped: (error) => error === budget.stop,
    /** The code and message this call's stop carries. */
    why: () => ({ code: budget.stop.code, message: budget.stop.message }),
  };
}

/** @typedef {ReturnType<typeof reader>} Reader */
