// Copies and comparisons inline-bind-flow.js makes of data it has already read (inline-bind-flow-read.js), never of
// the caller's objects. Each keeps every own slot's descriptor, so an accessor is copied as an accessor and never run.
// Every built-in is taken at load, so a page that replaces one later changes nothing here.

import { fieldPath } from '../model/binding.js';
import { own, put } from './inline-bind-flow-read.js';

/** @typedef {import('./inline-bind-flow.js').State} State */
/** @typedef {import('./inline-bind-flow.js').Target} Target */
/** @typedef {import('../model/binding.js').BindingSection} Section */

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, isArray = ArrayCtor.isArray;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const create = ObjectCtor.create, hasOwn = ObjectCtor.hasOwn, is = ObjectCtor.is;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const SavedMap = GLOBAL.Map, mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
const mapHas = SavedMap.prototype.has;
const SavedSet = GLOBAL.Set, setAdd = SavedSet.prototype.add, setHas = SavedSet.prototype.has;
const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
/** @param {unknown} v @returns {v is unknown[]} */
const isList = (v) => apply(isArray, undefined, [v]);

/** @param {unknown} value @returns {value is object} */
const plainData = (value) => {
  if (value === null || typeof value !== 'object') return false;
  const proto = apply(protoOf, undefined, [value]);
  return proto === OBJECT_PROTO || proto === ARRAY_PROTO || proto === null;
};

/** One own slot of `value` as a descriptor with no prototype. @param {object} value @param {PropertyKey} key
 * @returns {PropertyDescriptor} */
function slotOf(value, key) {
  const slot = apply(describe, undefined, [value, key]);
  const entry = /** @type {PropertyDescriptor} */ (/** @type {unknown} */ ({ __proto__: null,
    enumerable: slot.enumerable, configurable: slot.configurable }));
  if (apply(hasOwn, undefined, [slot, 'value'])) {
    entry.value = slot.value;
    entry.writable = slot.writable;
  } else {
    entry.get = slot.get;
    entry.set = slot.set;
  }
  return entry;
}

/** A copy of `value` that shares nothing with it, slot by slot. @template T @param {T} value
 * @param {Map<object, object>} [seen] @returns {T} */
export function snapshot(value, seen = construct(SavedMap, [])) {
  if (!plainData(value)) return value;
  if (apply(mapHas, seen, [value])) return /** @type {T} */ (apply(mapGet, seen, [value]));
  const copy = apply(isArray, undefined, [value]) ? construct(ArrayCtor, [])
    : apply(create, undefined, [apply(protoOf, undefined, [value])]);
  apply(mapSet, seen, [value, copy]);
  const keys = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    const slot = slotOf(value, keys[i]);
    if (apply(hasOwn, undefined, [slot, 'value'])) slot.value = snapshot(slot.value, seen);
    apply(define, undefined, [copy, keys[i], slot]);
  }
  return copy;
}

/** Whether `a` and `b` hold the same data: the same prototypes, keys and descriptors, and the same accessors.
 * @param {unknown} a @param {unknown} b @param {Map<object, unknown>} [seen] @returns {boolean} */
export function sameData(a, b, seen = construct(SavedMap, [])) {
  if (apply(is, undefined, [a, b])) return true;
  if (!plainData(a) || !plainData(b) || apply(protoOf, undefined, [a]) !== apply(protoOf, undefined, [b])) return false;
  if (apply(mapHas, seen, [a])) return apply(mapGet, seen, [a]) === b;
  apply(mapSet, seen, [a, b]);
  const keys = apply(ownKeys, undefined, [a]);
  if (keys.length !== apply(ownKeys, undefined, [b]).length) return false;
  for (let i = 0; i < keys.length; i++) {
    if (!apply(hasOwn, undefined, [b, keys[i]])) return false;
    const left = slotOf(a, keys[i]), right = slotOf(b, keys[i]);
    const data = apply(hasOwn, undefined, [left, 'value']);
    if (data !== apply(hasOwn, undefined, [right, 'value']) || left.get !== right.get || left.set !== right.set
      || (data && !sameData(left.value, right.value, seen))) return false;
  }
  return true;
}

/** The own descriptors of `value` as a record with no prototype, each with no prototype. @param {object} value */
export function slotsOf(value) {
  const out = /** @type {Record<PropertyKey, PropertyDescriptor>} */ (/** @type {unknown} */ ({ __proto__: null }));
  const keys = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    apply(define, undefined, [out, keys[i],
      { __proto__: null, value: slotOf(value, keys[i]), writable: true, enumerable: true, configurable: true }]);
  }
  return out;
}

/** The own string names of `value`, as getOwnPropertyNames lists them. @param {object} value @returns {string[]} */
export function namesOf(value) {
  const keys = apply(ownKeys, undefined, [value]), out = [];
  for (let i = 0; i < keys.length; i++) {
    if (typeof keys[i] === 'string') apply(define, undefined, [out, out.length,
      { __proto__: null, value: keys[i], writable: true, enumerable: true, configurable: true }]);
  }
  return out;
}

/** @param {Set<string>} keys @param {unknown} ref */
function addKey(keys, ref) {
  const key = fieldPath(ref)?.[0];
  if (key) apply(setAdd, keys, [key]);
}

/** @param {State} state @param {Target[]} [ignoreBindings] @returns {Set<string>} */
export function bindingKeys(state, ignoreBindings = []) {
  const keys = /** @type {Set<string>} */ (construct(SavedSet, []));
  for (let s = 0; s < SURFACES.length; s++) {
    let ignored;
    for (let i = 0; i < ignoreBindings.length; i++)
      if (ignored === undefined && ignoreBindings[i].surface === SURFACES[s]) ignored = ignoreBindings[i].block;
    const seen = construct(SavedSet, []);
    const visit = (blocks) => {
      if (!isList(blocks) || apply(setHas, seen, [blocks])) return;
      apply(setAdd, seen, [blocks]);
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (block !== ignored) addKey(keys, own(own(block, 'binding'), 'field'));
        const refs = own(own(block, 'intent'), 'boundFieldRefs');
        if (isList(refs)) for (let r = 0; r < refs.length; r++) addKey(keys, refs[r]);
        visit(own(block, 'blocks'));
      }
    };
    visit(own(own(own(state, 'surfaces'), SURFACES[s]), 'blocks'));
  }
  return keys;
}

/** The state with each selected block replaced by a copy of it. @template {State} S @param {S} state
 * @param {Target[]} selected @returns {S} */
export function isolateTargets(state, selected) {
  const surfaces = { ...state.surfaces };
  for (let s = 0; s < selected.length; s++) {
    const { surface, block } = selected[s], section = surfaces[surface], blocks = [];
    for (let i = 0; i < section.blocks.length; i++)
      put(blocks, i, section.blocks[i] === block ? snapshot(block) : section.blocks[i]);
    put(surfaces, surface, { ...section, blocks });
  }
  return { ...state, surfaces };
}

/** @param {Section} section @param {string} blockId */
export function blockOf(section, blockId) {
  const blocks = section.blocks;
  for (let i = 0; i < blocks.length; i++) if (own(blocks[i], 'id') === blockId) return blocks[i];
  return undefined;
}

