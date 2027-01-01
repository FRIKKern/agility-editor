// The parts of a search that walk a document already read by doc-search-read.js: its blocks in order, a block's
// text leaves, its bound field and a query's matcher. Every value is read as an own data slot, never through a
// prototype, and every built-in is taken at load; loops are indexed, so no iterator or array method decides anything.

import { fieldItems } from '../model/nested-fields.js';
import { put } from './doc-search-read.js';

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, describe = REFLECT.getOwnPropertyDescriptor;
const hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray, RegExpCtor = GLOBAL.RegExp;
const exec = RegExpCtor.prototype.exec, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const sliceText = GLOBAL.String.prototype.slice, TypeErrorCtor = GLOBAL.TypeError;

export const PRIMARY = ['heading', 'text', 'content'];
const LABELS = ['title', 'label', 'caption', 'alt', 'attribution'];
export const TEXT_TYPES = ['string', 'text', 'portableDoc'];
const CONTAINERS = ['slots', 'body', 'items', 'blocks', 'inline', 'runs', 'children'];
/** The characters a literal escapes for a pattern: . * + ? ^ $ { } ( ) | [ ] \ */
const SPECIAL = [46, 42, 43, 63, 94, 36, 123, 125, 40, 41, 124, 91, 93, 92];

/** @typedef {(string | number)[]} Path */
/** @typedef {{ __proto__?: null, path: Path, text: string }} Leaf */
/** @typedef {{ blockId: string, fieldKey: string, start: number, end: number, match: string }} Match */
/** @typedef {Record<string, unknown>} Rec */
/** @typedef {(steps: number) => void} Spend */
/** @typedef {{ __proto__?: null, block: Rec, path: number[] }} Spot */

/** @param {string} message */
export const typeError = (message) => construct(TypeErrorCtor, [message]);

/** `value`'s own data at `key`; never a prototype's.
 * @param {unknown} value @param {PropertyKey} key @returns {unknown} */
export function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const slot = apply(describe, undefined, [value, key]);
  return slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : undefined;
}

/** `value`'s own enumerable data at `key`: what an object spread would carry.
 * @param {unknown} value @param {PropertyKey} key @returns {unknown} */
export function shown(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const slot = apply(describe, undefined, [value, key]);
  return slot !== undefined && slot.enumerable && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : undefined;
}

/** Whether `value` is an own key of `record`. @param {unknown} record @param {PropertyKey} key */
export const holds = (record, key) => record !== null && typeof record === 'object'
  && apply(hasOwn, undefined, [record, key]);

/** @param {unknown} value */
export const listed = (value) => apply(isArray, undefined, [value]);

/** Whether `list` holds `value`. @param {readonly unknown[]} list @param {unknown} value */
export function has(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** @template T @param {T[]} list @param {T} value */
export const add = (list, value) => put(list, list.length, value);

/** `path` with `key` after it, as a fresh list. @param {Path} path @param {string | number} key @returns {Path} */
export function extend(path, key) {
  const out = /** @type {Path} */ (construct(ArrayCtor, []));
  for (let i = 0; i < path.length; i++) add(out, path[i]);
  add(out, key);
  return out;
}

/** @param {Path} path */
export function joined(path) {
  let out = '';
  for (let i = 0; i < path.length; i++) out += i ? `.${path[i]}` : `${path[i]}`;
  return out;
}

/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(sliceText, text, [start, end]);

/** @param {unknown} doc */
export const bound = (doc) => holds(doc, 'section');

/** @param {unknown} doc */
export const treeOf = (doc) => bound(doc) ? own(doc, 'section') : doc;

/** The schema field named `key`, for a bound document. @param {unknown} doc @param {unknown} key */
export function fieldOf(doc, key) {
  if (!bound(doc)) return undefined;
  const fields = /** @type {unknown[]} */ (own(own(doc, 'schema'), 'fields'));
  if (!listed(fields)) throw typeError('The schema needs a list of fields');
  for (let i = 0; i < fields.length; i++) {
    const field = own(fields, i);
    if (field === null || typeof field !== 'object') throw typeError('A schema field must be a record');
    if (own(field, 'name') === key) return field;
  }
  return undefined;
}

/** @param {unknown} field */
export const isReadonly = (field) => own(field, 'readonly') === true || own(field, 'readOnly') === true;

/** Every block of `tree` in document order, with its index path; each block costs a step.
 * @param {unknown} tree @param {Spend} spend @returns {Spot[]} */
export function walk(tree, spend) {
  /** @type {Spot[]} */ const out = [];
  /** @param {unknown} node @param {number[]} parent */
  const step = (node, parent) => {
    const blocks = /** @type {unknown[]} */ (own(node, 'blocks'));
    if (!listed(blocks)) throw typeError('A block tree needs a list of blocks');
    for (let i = 0; i < blocks.length; i++) {
      spend(1);
      const block = /** @type {Rec} */ (own(blocks, i)), path = /** @type {number[]} */ (extend(parent, i));
      if (block === null || typeof block !== 'object') throw typeError('A block must be a record');
      add(out, { __proto__: null, block, path });
      if (listed(own(block, 'blocks'))) step(block, path);
    }
  };
  step(tree, []);
  return out;
}

/** The keys a block or nested value searches, the first set primary key first. @param {unknown} value */
export function localKeys(value) {
  /** @type {string[]} */ const keys = [];
  for (let i = 0; i < PRIMARY.length; i++) {
    if (own(value, PRIMARY[i]) != null) { add(keys, PRIMARY[i]); break; }
  }
  for (let i = 0; i < LABELS.length; i++) add(keys, LABELS[i]);
  for (let i = 0; i < CONTAINERS.length; i++) add(keys, CONTAINERS[i]);
  return keys;
}

/** Every text leaf under `value`, in order. A nested field belongs to the document, never to the local patch.
 * @param {unknown} value @param {Path} path @param {Leaf[]} out @param {Spend} spend
 * @param {(binding: unknown) => boolean} [nested] */
export function leaves(value, path, out, spend, nested) {
  spend(1);
  if (typeof value === 'string') {
    add(out, { __proto__: null, path, text: value });
  } else if (listed(value)) {
    const list = /** @type {unknown[]} */ (value);
    for (let i = 0; i < list.length; i++) leaves(own(list, i), extend(path, i), out, spend, nested);
  } else if (value !== null && typeof value === 'object') {
    if (own(value, 'type') === 'list' && nested?.(own(value, 'binding'))) return out;
    const keys = localKeys(value);
    for (let i = 0; i < keys.length; i++) leaves(own(value, keys[i]), extend(path, keys[i]), out, spend, nested);
  }
  return out;
}

/** A patch can change an outer item's words. Show inner fields in search and leave them to the field editor.
 * @param {Rec} block @param {Rec} values @param {Find} find @param {string[]} hidden
 * @param {boolean} liveAlt @param {Spend} spend */
export function localHits(block, values, find, hidden, liveAlt, spend) {
  const id = own(block, 'id'), keys = localKeys(block), hits = [], fields = [];
  /** @param {unknown} binding */
  function nested(binding) {
    if (!binding) return false;
    const words = fieldItems(binding, values), key = /** @type {string} */ (own(binding, 'field'));
    if (!words) return false;
    if (words.length && (find.fieldKey === undefined || find.fieldKey === key)) {
      const text = words[0], spans = find.spans(id, key, text, 0);
      if (spans.length) add(fields, { __proto__: null, path: [], text, spans, offset: 0 });
    }
    return true;
  }
  // Columns with a field of their own show only that field.
  if (own(block, 'type') === 'columns' && !own(own(block, 'binding'), 'field')) {
    leaves(own(block, 'columns'), [], [], spend, nested);
  }
  for (let k = 0; k < keys.length; k++) {
    const key = keys[k];
    if (key === 'blocks' || has(hidden, key) || (liveAlt && key === 'alt')) continue;
    if (key === 'items' && own(block, 'type') === 'list' && own(own(block, 'binding'), 'field')) continue;
    if (find.fieldKey !== undefined && key !== 'items') continue;
    const found = leaves(own(block, key), [key], [], spend, nested);
    for (let i = 0; find.fieldKey === undefined && i < found.length; i++) {
      const { path, text } = found[i], spans = find.spans(id, joined(path), text, 0);
      if (spans.length) add(hits, { __proto__: null, path, text, spans, offset: 0 });
    }
  }
  return { hits, fields };
}

/** The text leaves of a bound value, by its field's type.
 * @param {unknown} value @param {unknown} field @param {Spend} spend */
export function boundLeaves(value, field, spend) {
  /** @type {Leaf[]} */ const out = [];
  const type = own(field, 'type');
  if (type === 'image') return leaves(own(value, 'alt'), ['alt'], out, spend);
  const textual = field === undefined || field === null || type === 'url' || has(TEXT_TYPES, type);
  if (textual) return leaves(value, [], out, spend);
  return out;
}

/** @param {string} text */
function escaped(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const char = cut(text, i, i + 1);
    out += has(SPECIAL, apply(charCodeAt, text, [i])) ? `\\${char}` : char;
  }
  return out;
}

/** @typedef {{ __proto__?: null, role: unknown, fieldKey: unknown,
 *   spans: (blockId: unknown, fieldKey: string, text: string, offset: number) => Match[] }} Find */

/** A query's matcher, or undefined when it has no text. @param {unknown} query @returns {Find | undefined} */
export function matcher(query) {
  const q = typeof query === 'string' ? { __proto__: null, text: query } : query;
  if (q === null || q === undefined) return undefined;
  const text = own(q, 'text');
  if (!text) return undefined;
  if (typeof text !== 'string') throw typeError('The query text must be a string');
  const literal = escaped(text), word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
  const pattern = own(q, 'wholeWord') ? `(?<!${word})${literal}(?!${word})` : literal;
  const re = construct(RegExpCtor, [pattern, own(q, 'caseSensitive') ? 'gu' : 'giu']);
  return {
    // The role and field filters were read from a spread of the query, so only its enumerable keys count.
    __proto__: null, role: shown(q, 'role'), fieldKey: shown(q, 'fieldKey'),
    spans(blockId, fieldKey, text, offset) {
      /** @type {Match[]} */ const out = [];
      re.lastIndex = 0;
      for (let found = apply(exec, re, [text]); found !== null; found = apply(exec, re, [text])) {
        const start = offset + found.index, match = found[0];
        add(out, /** @type {Match} */ ({ blockId, fieldKey, start, end: start + match.length, match }));
      }
      return out;
    },
  };
}
