// The loss ledger of each type contract (M5): what a turn-into keeps and drops of the fields and binding modes the
// two contracts declare, and what a round trip back restores. A stored block's own drops (legacy keys, values that
// are absent, fields a map carries elsewhere) are planned per block by planTurnInto; blockLedger reports them. A
// ledger is signed only by the owner, so every ledger here, each conversion's included, says unsigned until that
// sign-off is recorded: nothing in code signs on the owner's behalf.
// A block's map and drops are read as own data, each (object, key) described once per call: no getter, proxy trap
// result or prototype member stands in for a path, and a page that replaces a built-in changes no ledger.

import { TYPE_CONTRACTS } from './type-contracts.js';

// Built-ins taken at load, so a page that replaces one changes no ledger and no refusal.
const { apply, ownKeys } = Reflect;
const { defineProperty, freeze, getOwnPropertyDescriptor: describe, hasOwn, keys: objectKeys } = Object;
const { isArray } = Array;
const { isSafeInteger } = Number;
const SavedMap = Map, SavedTypeError = TypeError, SavedRangeError = RangeError;
const { get: mapGet, has: mapHas, set: mapSet } = Map.prototype;
// What the reader records when a trap throws: a value no descriptor can be.
const FAILED = Symbol('failed');
// The iterator key taken at load, so a page that replaces Symbol cannot move the drops' own iterator aside.
const ITERATOR = Symbol.iterator;
const NOT_A_MAP = 'the map must be own data: each source path to a destination path';
const NOT_DROPS = 'the drops must be a list of own path strings';

/** @typedef {import('./type-contracts.js').TypeContract} TypeContract */
/** @typedef {Readonly<{ kept: readonly string[], dropped: readonly string[] }>} Split */
/** @typedef {Readonly<{ status: 'unsigned', signer: 'owner' }>} Signoff */
/** @typedef {Readonly<{ version: number, from: string, to: string, kept: readonly string[],
 *   dropped: readonly string[], bindingModes: Split,
 *   roundTrip: Readonly<{ exact: boolean, restores: readonly string[], loses: readonly string[] }>,
 *   signoff: Signoff }>} LossLedger */
/** @typedef {Readonly<{ version: number, from: string, to: string,
 *   mapped: readonly Readonly<{ from: string, to: string }>[], kept: readonly string[], dropped: readonly string[],
 *   declared: LossLedger, signoff: Signoff }>} BlockLedger */
/** @typedef {Readonly<{ version: number, type: string, role: string, fields: readonly string[],
 *   bindingModes: readonly string[], conversions: Readonly<Record<string, LossLedger>>,
 *   signoff: Signoff }>} TypeLedger */

export const LEDGER_VERSION = 1;

/** Who must sign and that nobody has yet. A signed ledger needs the owner's recorded sign-off, never this code. */
// Frozen at load, when the built-ins are taken, so a page that replaces Object.freeze later changes no sign-off.
export const SIGNOFF = /** @type {Signoff} */ (Object.freeze({ status: 'unsigned', signer: 'owner' }));

/** Defines `value` at `key` as plain data. The descriptor has no prototype, so a planted Object.prototype.get cannot
 * make it an accessor, and no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
function place(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  defineProperty(target, key, /** @type {PropertyDescriptor} */ (entry));
}

/** Puts `value` into a sorted list after any equal one, as Array.prototype.sort orders strings.
 * @template T @param {T[]} list @param {T} value @param {(item: T) => string} rank */
function insert(list, value, rank) {
  let at = list.length;
  for (; at > 0 && rank(value) < rank(list[at - 1]); at -= 1) place(list, at, list[at - 1]);
  place(list, at, value);
}

const self = (/** @type {string} */ item) => item;

// The built-ins blockLedger names as Object, so its ledger reads as the plain code it replaces.
const SAVED_OBJECT = freeze({ __proto__: null, freeze });

/** `list` with its own iterator, so spreading it reads its items and never Array.prototype's iterator or a planted
 * next. @param {string[]} list @returns {string[]} */
function listed(list) {
  const iterate = () => {
    let at = 0;
    const step = () => at < list.length
      ? { __proto__: null, value: list[at++], done: false } : { __proto__: null, value: undefined, done: true };
    return { __proto__: null, next: step };
  };
  defineProperty(list, ITERATOR, /** @type {PropertyDescriptor} */ ({ __proto__: null, value: iterate }));
  return list;
}

/** @param {readonly string[]} list @param {string} item */
function includes(list, item) {
  for (let i = 0; i < list.length; i += 1) if (list[i] === item) return true;
  return false;
}

/** A per-call reader of own property descriptors keyed by (object, key), a number keyed as its string: an object
 * passed twice or a key asked twice is described once, so a proxy's trap runs once. A throw reads as FAILED. */
function reader() {
  const seen = new SavedMap();
  /** @param {object} object @param {string | number} key @returns {PropertyDescriptor | undefined | typeof FAILED} */
  return (object, key) => {
    const name = typeof key === 'number' ? '' + key : key;
    let own = apply(mapGet, seen, [object]);
    if (own === undefined) {
      own = new SavedMap();
      apply(mapSet, seen, [object, own]);
    }
    if (!apply(mapHas, own, [name])) {
      let entry;
      try {
        entry = describe(object, name);
      } catch {
        entry = FAILED;
      }
      apply(mapSet, own, [name, entry]);
    }
    return apply(mapGet, own, [name]);
  };
}

/** The string a descriptor holds as own data, else a TypeError: an accessor, a missing key, a throw or another value.
 * @param {PropertyDescriptor | undefined | typeof FAILED} entry @param {string} message @returns {string} */
function text(entry, message) {
  const value = entry !== undefined && entry !== FAILED && hasOwn(entry, 'value') ? entry.value : undefined;
  if (typeof value !== 'string') throw new SavedTypeError(message);
  return value;
}

/** @param {unknown} type @param {string} side @returns {TypeContract} */
function contractOf(type, side) {
  const found = typeof type === 'string' && hasOwn(TYPE_CONTRACTS, type) ? TYPE_CONTRACTS[type] : null;
  if (!found) throw new SavedRangeError(`the ${side} type has no contract`);
  return found;
}

/** @param {readonly string[]} source @param {readonly string[]} target @returns {Split} */
function split(source, target) {
  /** @type {string[]} */ const kept = [], dropped = [];
  for (let i = 0; i < source.length; i += 1) insert(includes(target, source[i]) ? kept : dropped, source[i], self);
  return freeze({ kept: freeze(kept), dropped: freeze(dropped) });
}

/**
 * The declared ledger for turning one contract type into another, copying each field to the same path. Kept
 * fields come back on the way home; the round trip is exact only when nothing, binding modes included, is dropped.
 * @param {unknown} from @param {unknown} to @returns {LossLedger}
 */
export function lossLedger(from, to) {
  const source = contractOf(from, 'source');
  const target = contractOf(to, 'target');
  const fields = split(source.fields, target.fields);
  const bindingModes = split(source.bindingModes, target.bindingModes);
  return freeze({
    version: LEDGER_VERSION, from: source.type, to: target.type, kept: fields.kept, dropped: fields.dropped,
    bindingModes,
    roundTrip: freeze({
      exact: fields.dropped.length === 0 && bindingModes.dropped.length === 0,
      restores: fields.kept, loses: fields.dropped,
    }),
    signoff: SIGNOFF,
  });
}

/**
 * One block's ledger for the author to confirm. `mapped` says where the map carries each stored field, `kept` names
 * every stored path that survives (a carried binding included) and `dropped` is the block's exact drops, the list
 * its op must state. `declared` is the two contracts' ledger: the promise for any block of the source type. The map's
 * own enumerable string keys and the drops' own items are read once each; an accessor, a hole, a value that is not a
 * string or a trap's throw refuses with a TypeError.
 * @param {string} from @param {string} to @param {Readonly<Record<string, string>>} map
 * @param {boolean} bound whether the plan carries the block's binding @param {readonly string[]} given
 * @returns {BlockLedger}
 */
export function blockLedger(from, to, map, bound, given) {
  const declared = lossLedger(from, to);
  const read = reader();
  if (map === null || (typeof map !== 'object' && typeof map !== 'function')) throw new SavedTypeError(NOT_A_MAP);
  /** @type {(string | symbol)[]} */ let keys;
  try {
    keys = ownKeys(map);
  } catch {
    throw new SavedTypeError(NOT_A_MAP);
  }
  /** @type {Readonly<{ from: string, to: string }>[]} */ const mapped = [];
  /** @type {string[]} */ const kept = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const entry = read(map, key);
    if (entry === undefined || (entry !== FAILED && entry.enumerable !== true)) continue;
    insert(mapped, freeze({ from: key, to: text(entry, NOT_A_MAP) }), (item) => item.from);
    insert(kept, key, self);
  }
  if (bound) insert(kept, 'binding', self);
  let list = false;
  try {
    list = isArray(given);
  } catch {
    list = false;
  }
  const length = list ? read(given, 'length') : undefined;
  const size = length !== undefined && length !== FAILED && hasOwn(length, 'value') ? length.value : -1;
  if (!isSafeInteger(size) || size < 0) throw new SavedTypeError(NOT_DROPS);
  /** @type {string[]} */ const items = [];
  for (let i = 0; i < size; i += 1) place(items, i, text(read(given, i), NOT_DROPS));
  const Object = SAVED_OBJECT, drops = listed(items);
  return freeze({
    version: LEDGER_VERSION, from: declared.from, to: declared.to, mapped: freeze(mapped), kept: freeze(kept),
    dropped: Object.freeze([...drops]),
    declared, signoff: SIGNOFF,
  });
}

/** One type's ledger: a loss ledger for each declared target and its sign-off state.
 * @param {unknown} type @returns {TypeLedger} */
export function typeLedger(type) {
  const found = contractOf(type, 'block');
  /** @type {Record<string, LossLedger>} */ const conversions = {};
  for (let i = 0; i < found.targets.length; i += 1) {
    place(conversions, found.targets[i], lossLedger(found.type, found.targets[i]));
  }
  return freeze({
    version: LEDGER_VERSION, type: found.type, role: found.role, fields: found.fields,
    bindingModes: found.bindingModes, conversions: freeze(conversions), signoff: SIGNOFF,
  });
}

/** The sign-off state across every contract: which ledgers still wait for the owner. */
export function ledgerSignoff() {
  const types = objectKeys(TYPE_CONTRACTS);
  /** @type {string[]} */ const unsigned = [];
  for (let i = 0; i < types.length; i += 1) {
    if (typeLedger(types[i]).signoff.status === 'unsigned') place(unsigned, unsigned.length, types[i]);
  }
  return freeze({ total: types.length, signed: types.length - unsigned.length, unsigned: freeze(unsigned) });
}
