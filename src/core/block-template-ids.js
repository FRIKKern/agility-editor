// The names a block template must not reuse, and the ids it mints around them. The state, its blocks, bindings and
// field list are read as own enumerable data only: no getter runs, no prototype fills a gap or a hole, and a trap
// that throws reads as no data. Within one call each (object, key) is read once, however often the object recurs.
// Built-ins are taken at load, so page code that replaces one later changes no name and no id.

/** @typedef {import('../ops/binding.js').BindingState<import('../model/types.js').Section>} TemplateState */

const SavedMap = Map;
const SavedSet = Set;
const SavedTypeError = TypeError;
const { apply, ownKeys } = Reflect;
const { create, defineProperty, getOwnPropertyDescriptor, hasOwn } = Object;
const { isArray } = Array;
const { isSafeInteger } = Number;
const mapGet = Map.prototype.get;
const mapHas = Map.prototype.has;
const mapSet = Map.prototype.set;
const setAdd = Set.prototype.add;
const setHas = Set.prototype.has;
const stringIndexOf = String.prototype.indexOf;
const stringSlice = String.prototype.slice;
const regexpExec = RegExp.prototype.exec;

const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const NONE = Symbol('none');
const KEYS = Symbol('keys');
const MAX_LENGTH = 0xffffffff;
const ABSENT = Object.freeze({ __proto__: null, value: /** @type {unknown} */ (NONE), shown: false });

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** @param {unknown} value @returns {value is object} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** An array index, 0 to 2^32 - 2, written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < MAX_LENGTH && '' + index === key;
}

/** Defines `value` at `key` as plain data; the descriptor has no prototype, so no inherited get or set mixes in.
 * @param {object} target @param {number} key @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  defineProperty(target, key, /** @type {PropertyDescriptor} */ (entry));
}

/** The first segment of a dotted field path, when every segment is a safe name; split, test and Set are not used.
 * @param {unknown} field @returns {string | undefined} */
function fieldHead(field) {
  if (typeof field !== 'string') return undefined;
  /** @type {string | undefined} */ let head;
  for (let start = 0; ;) {
    const dot = apply(stringIndexOf, field, ['.', start]);
    const part = apply(stringSlice, field, [start, dot < 0 ? field.length : dot]);
    if (apply(regexpExec, SEGMENT, [part]) === null || part === '__proto__' || part === 'constructor'
      || part === 'prototype') return undefined;
    if (head === undefined) head = part;
    if (dot < 0) return head;
    start = dot + 1;
  }
}

/** Per-call readers: `own` is one read of an own data property (NONE for an accessor, a gap or a trap that throws),
 * `shown` the same but NONE unless enumerable, `keys` one listing of an object's own keys. Both are cached per
 * (object, key), with a number key read as its string, so an object met twice is never read twice. */
function reads() {
  const cache = new SavedMap();
  /** @param {object} record */
  function entries(record) {
    let seen = apply(mapGet, cache, [record]);
    if (seen === undefined) {
      seen = new SavedMap();
      apply(mapSet, cache, [record, seen]);
    }
    return seen;
  }
  /** @param {unknown} record @param {string | number} key @returns {{ value: unknown, shown: boolean }} */
  function read(record, key) {
    const k = typeof key === 'number' ? '' + key : key;
    if (record === null || typeof record !== 'object') return ABSENT;
    const seen = entries(record);
    if (apply(mapHas, seen, [k])) return apply(mapGet, seen, [k]);
    const found = { __proto__: null, value: /** @type {unknown} */ (NONE), shown: false };
    try {
      const entry = getOwnPropertyDescriptor(record, k);
      if (entry !== undefined && hasOwn(entry, 'value')) {
        found.value = entry.value;
        found.shown = entry.enumerable === true;
      }
    } catch {
      found.value = NONE;
    }
    apply(mapSet, seen, [k, found]);
    return found;
  }
  return {
    /** @param {unknown} record @param {string | number} key */
    own: (record, key) => read(record, key).value,
    /** @param {unknown} record @param {string | number} key */
    shown(record, key) {
      const found = read(record, key);
      return found.shown ? found.value : NONE;
    },
    /** @param {unknown} record @returns {(string | symbol)[]} */
    keys(record) {
      if (record === null || typeof record !== 'object') return [];
      const seen = entries(record);
      if (apply(mapHas, seen, [KEYS])) return apply(mapGet, seen, [KEYS]);
      /** @type {(string | symbol)[]} */ let list;
      try {
        list = ownKeys(record);
      } catch {
        list = [];
      }
      apply(mapSet, seen, [KEYS, list]);
      return list;
    },
  };
}

/** A list's own length, read once: a safe integer from 0 to 2^32 - 1, else -1.
 * @param {ReturnType<typeof reads>} read @param {unknown} list */
function listLength(read, list) {
  const length = isList(list) ? read.own(list, 'length') : NONE;
  return typeof length === 'number' && isSafeInteger(length) && length >= 0 && length <= MAX_LENGTH ? length : -1;
}

/** @param {TemplateState} state @returns {Set<string>} */
export function reservedNames(state) {
  const read = reads();
  /** @type {Set<string>} */ const names = new SavedSet();
  const add = (/** @type {unknown} */ name) => { if (typeof name === 'string') apply(setAdd, names, [name]); };
  const section = read.shown(state, 'section');
  add(read.shown(section, 'id'));
  const docKeys = read.keys(read.shown(state, 'doc'));
  for (let i = 0; i < docKeys.length; i++) add(docKeys[i]);

  const seen = new SavedSet();
  /** @type {Record<number, unknown>} */ const pending = create(null);
  let top = 0;
  pending[top++] = read.shown(section, 'blocks');
  while (top > 0) {
    const value = pending[--top];
    if (value === null || typeof value !== 'object' || apply(setHas, seen, [value])) continue;
    apply(setAdd, seen, [value]);
    if (isRecord(value)) {
      add(read.shown(value, 'id'));
      const binding = read.shown(value, 'binding');
      if (isRecord(binding)) add(fieldHead(read.shown(binding, 'field')));
    }
    const keys = read.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const child = read.shown(value, key);
      if (child !== NONE) pending[top++] = child;
    }
  }

  const fields = read.shown(read.shown(state, 'schema'), 'fields');
  const length = listLength(read, fields);
  const indices = length > 0 ? read.keys(fields) : [];
  for (let i = 0; i < indices.length; i++) {
    const key = indices[i];
    if (typeof key !== 'string' || !isIndex(key) || +key >= length) continue;
    add(fieldHead(read.shown(read.shown(fields, key), 'name')));
  }
  return names;
}

/** Reserve one suffix across the members so deleting a member cannot mix two groups. Stems are a list of own
 * strings; anything else is refused before any id is minted. @param {Set<string>} used @param {string[]} stems
 * @returns {string[]} */
export function mintGroup(used, stems) {
  const read = reads();
  const length = listLength(read, stems);
  if (length < 0) throw new SavedTypeError('Expected a list of stems');
  /** @type {Record<number, string>} */ const list = create(null);
  for (let i = 0; i < length; i++) {
    const stem = read.shown(stems, i);
    if (typeof stem !== 'string') throw new SavedTypeError('Expected each stem to be a string');
    list[i] = stem;
  }
  let index = 0;
  /** @type {string[]} */ let ids;
  let taken;
  do {
    index++;
    ids = [];
    taken = false;
    for (let i = 0; i < length; i++) {
      const id = `${list[i]}-${index}`;
      put(ids, i, id);
      if (apply(setHas, used, [id])) taken = true;
    }
  } while (taken);
  for (let i = 0; i < length; i++) apply(setAdd, used, [ids[i]]);
  return ids;
}

/** @param {Set<string>} used @param {string} stem */
export const mint = (used, stem) => mintGroup(used, [stem])[0];
