// What the Terminal frame check reads from its caller: the expected spec, its blocks, their detail and list, and the
// schema's field titles, each object described once per call as own data. No getter, setter or prototype member runs
// or supplies a value; a revoked or throwing proxy, and a list whose length disagrees with its own indexes, is no data.
// Every built-in is taken at load and lists are written by definition, so a page that later replaces one, or plants an
// index on Array.prototype, changes no expectation.
import { fieldPath } from '../model/binding.js';
import { validId } from './tui-rows.js';

/** @typedef {import('./tui-frame-check.js').ExpectedBlock} ExpectedBlock */
/** @typedef {{ data: Record<string, unknown>, list: unknown[] | null }} Own */
/** @typedef {{ blocks: ExpectedBlock[], focusId: unknown, fields: { name?: unknown, title?: unknown }[] | undefined }}
 *   Spec */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && '' + index === key
    ? index : -1;
}

/** One pass over an object's own string keys, each described once. A record keeps its own enumerable data; a list
 * keeps its items, and only when its own data `length` matches exactly the indexes it holds. Anything else, or a
 * trap's throw, is null. @param {unknown} value @returns {Own | null} */
function ownOf(value) {
  if (value === null || typeof value !== 'object') return null;
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {unknown[]} */ const items = [];
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    let length = -1, count = 0;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const field = apply(describe, undefined, [value, key]);
      const plain = field !== undefined && apply(hasOwn, undefined, [field, 'value']);
      if (list && key === 'length') length = plain ? field.value : -1;
      else if (!list) { if (plain && field.enumerable === true) put(data, key, field.value); }
      else if (indexOf(key) >= 0) {
        if (!plain) return null;
        put(items, indexOf(key), field.value);
        count += 1;
      }
    }
    if (!list) return { data, list: null };
    if (!apply(isSafeInteger, undefined, [length]) || length !== count) return null;
    for (let i = 0; i < length; i += 1) if (!apply(hasOwn, undefined, [items, i])) return null;
    return { data, list: items };
  } catch {
    return null;
  }
}

/** A record's own data, or null for a list, a non-object or an unreadable one. @param {unknown} value */
function recordOf(value) {
  const own = ownOf(value);
  return own && own.list === null ? own.data : null;
}

/** A copy of a list block's own data with a fresh items list, or null when it has no readable `items` list.
 * @param {unknown} value */
function listOf(value) {
  const data = recordOf(value), items = data && ownOf(data.items);
  if (!data || !items || !items.list) return null;
  put(data, 'items', items.list);
  return data;
}

/** One expected block as a record with no prototype, or null when it is not what the check can expect.
 * @param {unknown} value @returns {ExpectedBlock | null} */
function blockOf(value) {
  const d = recordOf(value);
  if (!d || !validId(d.id) || (d.fieldKey != null && !fieldPath(d.fieldKey))) return null;
  const text = (/** @type {unknown} */ value) => value === undefined || typeof value === 'string';
  if (!text(d.type) || !text(d.label) || !text(d.alt) || !text(d.destination)) return null;
  if (d.figure !== undefined && typeof d.figure !== 'boolean') return null;
  const list = d.list === undefined ? undefined : listOf(d.list);
  if (list === null) return null;
  /** @type {string[] | undefined} */ let detail;
  if (d.detail !== undefined) {
    const own = ownOf(d.detail);
    if (!own || !own.list) return null;
    detail = [];
    for (let i = 0; i < own.list.length; i += 1) {
      if (typeof own.list[i] !== 'string') return null;
      put(detail, i, own.list[i]);
    }
  }
  return /** @type {ExpectedBlock} */ (/** @type {unknown} */ ({ __proto__: null, id: d.id, type: d.type,
    level: d.level, fieldKey: d.fieldKey, figure: d.figure, label: d.label, alt: d.alt, detail,
    verbatim: d.type === 'code' && d.verbatim === true, destination: d.destination, list }));
}

/** The schema's field titles as fresh records of their own `name` and `title`; undefined when not a readable list.
 * @param {unknown} value */
function fieldsOf(value) {
  const own = ownOf(value);
  if (!own || !own.list) return undefined;
  /** @type {{ name?: unknown, title?: unknown }[]} */ const fields = [];
  for (let i = 0; i < own.list.length; i += 1) {
    const entry = recordOf(own.list[i]);
    put(fields, i, { __proto__: null, name: entry ? entry.name : undefined, title: entry ? entry.title : undefined });
  }
  return fields;
}

/** The spec read once: its blocks, focus (the first block's id when none is given) and field titles. Null when the
 * spec, its blocks or any block cannot be read or is not what the check can expect. @param {unknown} spec
 * @returns {Spec | null} */
export function readSpec(spec) {
  const data = recordOf(spec), listed = data && ownOf(data.blocks);
  if (!data || !listed || !listed.list) return null;
  /** @type {ExpectedBlock[]} */ const blocks = [];
  for (let i = 0; i < listed.list.length; i += 1) {
    const block = blockOf(listed.list[i]);
    if (!block) return null;
    put(blocks, i, block);
  }
  const focusId = data.focusId === undefined && blocks.length ? blocks[0].id : data.focusId;
  const read = { __proto__: null, blocks, focusId, fields: fieldsOf(data.fields) };
  return /** @type {Spec} */ (/** @type {unknown} */ (read));
}

/** A pane node's own data, read once, with its block's own data copied in its place: no prototype, no getter, and
 * a block that is no readable record is undefined. An unreadable pane has nothing. @param {unknown} pane
 * @returns {Record<string, unknown>} */
export function readPane(pane) {
  const data = recordOf(pane) ?? { __proto__: null };
  put(data, 'block', recordOf(data.block) ?? undefined);
  return data;
}
