// An inverse keeps the slots a gesture touched in the shape it always had, `{ op, [RESTORE]: { update, reverse } }`,
// so a host that copies its history as ordinary data still holds a working undo. Read back, it is caller data like
// any op: each part is read once, as own data, through the call's reader, and refused with the `op` code unless it
// has the shape this file wrote.
import { fieldPath } from '../model/binding.js';
import { DEPTH, MISSING, append, isObject, put } from './binding-read.js';
import { OpRefused } from './place.js';

/** @typedef {import('./binding-read.js').Reader} Reader */
/** @typedef {import('./binding-read.js').Slot} Slot */
/** @typedef {import('./binding-state.js').ValueChange} ValueChange */
/** @typedef {{ __proto__: null, id: unknown, block: unknown }} BlockChange */
/** @typedef {{ __proto__: null, field: unknown, index: number }} FieldEntry */
/** @typedef {{ __proto__: null, name: string, entry?: FieldEntry }} SchemaChange */
/** @typedef {{ __proto__: null, blocks?: BlockChange[], field?: SchemaChange, value?: ValueChange }} Change */
/** @typedef {'bind-field' | 'unbind-field' | 'set-bound-value' | 'add-doc-field' | 'remove-doc-field'} Verb */

export const RESTORE = Symbol('binding inverse');
const VERBS = ['bind-field', 'unbind-field', 'set-bound-value', 'add-doc-field', 'remove-doc-field'];
const isInteger = Number.isInteger, apply = Reflect.apply;

/** @param {unknown} name @returns {name is Verb} */
function isVerb(name) {
  for (let i = 0; i < VERBS.length; i++) if (VERBS[i] === name) return true;
  return false;
}

/** @param {Slot} slot @returns {PropertyDescriptor} */
export function descriptor(slot) {
  const { enumerable, configurable } = slot;
  const entry = slot.data ? { __proto__: null, value: slot.value, writable: slot.writable, enumerable, configurable }
    : { __proto__: null, get: slot.get, set: slot.set, enumerable, configurable };
  return /** @type {PropertyDescriptor} */ (/** @type {unknown} */ (entry));
}

/** The inverse of a change. @param {Change} back @param {Verb} forward @param {Verb} reverse */
export function inverse(back, forward, reverse) {
  /** @type {Record<string, unknown>} */ const update = { __proto__: null };
  if (back.blocks) {
    /** @type {unknown[]} */ const blocks = [];
    for (let i = 0; i < back.blocks.length; i++) append(blocks, back.blocks[i].block);
    put(update, 'blocks', blocks);
  }
  if (back.field) put(update, 'field', back.field);
  if (back.value) {
    const { path, entry } = back.value;
    put(update, 'value', entry ? { __proto__: null, path, entry: descriptor(entry) } : { __proto__: null, path });
  }
  return { op: reverse, [RESTORE]: { __proto__: null, update, reverse: forward } };
}

/** @returns {never} */
const refuse = () => {
  throw new OpRefused('op', 'the binding inverse must hold the slots it restores as data');
};

/** @param {Reader} r @param {unknown} entry @returns {Slot} */
function slotFrom(r, entry) {
  if (!r.record('op', entry)) refuse();
  const data = r.slot('op', /** @type {object} */ (entry), 'value') !== MISSING;
  /** @param {string} key */
  const flag = (key) => r.own('op', entry, key) === true;
  const get = data ? undefined : r.own('op', entry, 'get'), set = data ? undefined : r.own('op', entry, 'set');
  if ((get !== undefined && typeof get !== 'function') || (set !== undefined && typeof set !== 'function')) refuse();
  return { __proto__: null, data, value: data ? r.own('op', entry, 'value') : undefined, get, set,
    writable: data && flag('writable'), enumerable: flag('enumerable'), configurable: flag('configurable') };
}

/** @param {Reader} r @param {unknown} value @returns {ValueChange} */
function valueFrom(r, value) {
  if (!r.record('op', value)) refuse();
  const parts = r.items('op', r.own('op', value, 'path'));
  if (!parts.length || parts.length > DEPTH) refuse();
  /** @type {string[]} */ const path = [];
  for (let i = 0; i < parts.length; i++) {
    if (typeof parts[i] !== 'string' || fieldPath(parts[i])?.length !== 1) refuse();
    append(path, parts[i]);
  }
  const entry = r.own('op', value, 'entry');
  return { __proto__: null, path, entry: entry === undefined ? undefined : slotFrom(r, entry) };
}

/** @param {Reader} r @param {unknown} field @returns {SchemaChange} */
function fieldFrom(r, field) {
  if (!r.record('op', field)) refuse();
  const name = r.own('op', field, 'name'), entry = r.own('op', field, 'entry');
  if (typeof name !== 'string') refuse();
  if (entry === undefined) return { __proto__: null, name };
  if (!r.record('op', entry)) refuse();
  const index = r.own('op', entry, 'index');
  if (typeof index !== 'number' || !apply(isInteger, undefined, [index]) || index < 0) refuse();
  return { __proto__: null, name, entry: { __proto__: null, field: r.own('op', entry, 'field'), index } };
}

/** The change an inverse restores, its name and the name of its own inverse.
 * @param {Reader} r @param {object} op @param {Slot} tag
 * @returns {{ __proto__: null, update: Change, name: Verb, reverse: Verb }} */
export function readInverse(r, op, tag) {
  const payload = tag.data ? tag.value : undefined;
  if (!r.record('op', payload)) refuse();
  const update = r.own('op', payload, 'update'), reverse = r.own('op', payload, 'reverse');
  const name = r.own('op', op, 'op');
  if (!isVerb(name) || !isVerb(reverse) || !r.record('op', update)) refuse();
  /** @type {Change} */ const change = { __proto__: null };
  const blocks = r.own('op', update, 'blocks'), field = r.own('op', update, 'field');
  const value = r.own('op', update, 'value');
  if (blocks !== undefined) {
    const items = r.items('op', blocks);
    change.blocks = [];
    for (let i = 0; i < items.length; i++) {
      if (!isObject(items[i])) refuse();
      append(change.blocks, { __proto__: null, id: r.own('op', items[i], 'id'), block: items[i] });
    }
  }
  if (field !== undefined) change.field = fieldFrom(r, field);
  if (value !== undefined) change.value = valueFrom(r, value);
  return { __proto__: null, update: change, name, reverse };
}
