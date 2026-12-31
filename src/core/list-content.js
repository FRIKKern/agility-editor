// A list item as the list inspector edits it: its words, whether it is checked, and the stored value it came from.
// The stored item and the draft are read as own enumerable data only, each key once per call, with every built-in
// taken at load: no getter runs, a key the value lacks never comes from Object.prototype, a write never meets a setter
// on a prototype, and a proxy trap that throws or a revoked proxy reads as a record with no fields and throws nothing.
import { cleanWords } from '../model/block-words.js';
import { listItem, listItemKey } from '../model/list-items.js';
import { ownList } from '../model/own-data.js';

const ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;
const hasOwn = Object.hasOwn;
const isArray = Array.isArray;

/** Array.isArray, taken at load; a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** Defines `value` at `key` as data, past any setter on a prototype. @param {object} target @param {string} key
 * @param {unknown} value */
function put(target, key, value) {
  const slot = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  defineProperty(target, key, /** @type {PropertyDescriptor} */ (slot));
}

/** A record's own enumerable data, each key described once, in an object with no prototype; null when the value is
 * no record (a primitive or a list). An accessor gives nothing; a trap that throws gives no fields.
 * @param {unknown} value @returns {Record<string, unknown> | null} */
function ownFields(value) {
  if (value === null || typeof value !== 'object' || isList(value)) return null;
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  try {
    const keys = ownKeys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = describe(value, key);
      if (entry !== undefined && entry.enumerable === true && hasOwn(entry, 'value')) put(data, key, entry.value);
    }
  } catch {
    return { __proto__: null };
  }
  return data;
}

/** @param {unknown} stored */
export function itemDraft(stored) {
  const data = ownFields(stored);
  // Count the stored children before the reader leaves out the ones it can't show.
  const children = data?.children;
  const nested = isList(children) ? ownList(children).items : null;
  const item = listItem(nested ? { ...data, children: nested } : data ?? stored);
  const unseen = nested ? nested.length > item.lists.length : !!children;
  const key = data ? listItemKey(data) : 'text';
  const rich = isList(data ? data[key] : stored);
  return { ...item, text: rich ? item.text : cleanWords(item.text), stored, key, rich, unseen };
}

/** @param {ReturnType<typeof itemDraft>} item @param {string} text @param {boolean} checked */
export function writeItem(item, text, checked) {
  const draft = ownFields(item) ?? { __proto__: null };
  const stored = draft.stored;
  const wordsChanged = !draft.rich && text !== draft.text;
  const checkChanged = checked !== draft.checked;
  if (!wordsChanged && !checkChanged) return stored;
  const data = ownFields(stored);
  if (!data && !checkChanged) return text;
  /** @type {Record<string, unknown>} */
  const next = {};
  if (data) {
    const keys = ownKeys(data);
    for (let i = 0; i < keys.length; i += 1) {
      const key = /** @type {string} */ (keys[i]);
      put(next, key, data[key]);
    }
  } else put(next, 'text', stored);
  if (wordsChanged) put(next, typeof draft.key === 'string' ? draft.key : 'text', text);
  if (checkChanged || (hasOwn(next, 'checked') && typeof next.checked !== 'boolean')) put(next, 'checked', checked);
  return next;
}
