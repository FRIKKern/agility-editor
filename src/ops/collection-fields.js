// A list's and a form's patchable fields (patch-block.js). Values may be proxies beside page code that replaced
// built-ins or polluted a prototype, so checks read own data only, with built-ins taken at load: no accessor,
// prototype, iterator or array method runs. An accessor, hole, cycle or throwing trap fails the check, and what the
// trap threw is never passed on.
import { cleanWords } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { FORM_INTRO_KEYS, FORM_LABEL_KEYS, formIntroBound } from '../model/form-words.js';
import { listItem } from '../model/list-items.js';

const { construct, defineProperty, getOwnPropertyDescriptor, getPrototypeOf, ownKeys } = Reflect;
const { create, freeze, hasOwn, is } = Object;
const { isFinite, isSafeInteger } = Number;
const OBJECT = Object.prototype, isArray = Array.isArray, Unreadable = TypeError;

/** A fresh TypeError, never what a trap threw. @returns {never} */
function fault() {
  throw construct(Unreadable, ['expected own data properties']);
}

/** Defines data, so no prototype setter runs. @param {object} on @param {PropertyKey} key */
const put = (on, key, value) =>
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));

/** @param {any} value @param {PropertyKey} key */
function slot(value, key) {
  try {
    return getOwnPropertyDescriptor(value, key);
  } catch {
    return fault();
  }
}

/** An own data property; an accessor faults. @param {unknown} value @param {string} key */
function own(value, key) {
  const entry = slot(value, key);
  return entry === undefined ? undefined : hasOwn(entry, 'value') ? entry.value : fault();
}

/** Own enumerable data, read once into a record with no prototype. @param {object} value */
function data(value) {
  const bag = create(null);
  let keys, size = 0;
  try {
    keys = ownKeys(value);
  } catch {
    return fault();
  }
  for (let i = 0; i < keys.length; i++) {
    const entry = typeof keys[i] === 'string' ? slot(value, keys[i]) : undefined;
    if (!entry?.enumerable) continue;
    bag[keys[i]] = hasOwn(entry, 'value') ? entry.value : fault();
    size++;
  }
  return { bag, size };
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    const proto = isArray(value) ? undefined : getPrototypeOf(value);
    return proto === OBJECT || proto === null;
  } catch {
    return fault();
  }
}

/** A dense array's items, fresh; else null. @param {unknown} value @returns {any[] | null} */
function list(value) {
  try {
    if (!isArray(value)) return null;
  } catch {
    return fault();
  }
  const length = own(value, 'length'), items = [];
  for (let i = 0; i < length; i++) {
    const entry = slot(value, i);
    put(items, i, entry !== undefined && hasOwn(entry, 'value') ? entry.value : fault());
  }
  return items;
}

/** @param {readonly string[]} keys */
function keysOf(keys) {
  const copy = [];
  for (let i = 0; i < keys.length; i++) put(copy, i, keys[i]);
  return freeze(copy);
}
const LABEL_KEYS = keysOf(FORM_LABEL_KEYS), INTRO_KEYS = keysOf(FORM_INTRO_KEYS);
const WORD_KEYS = keysOf(['text', 'content']);

const visible = (value) => Boolean(cleanWords(value));
const optional = (value) => typeof value === 'string';

/** @param {any} block @param {unknown} fields */
export function boundCollectionEdit(block, fields) {
  try {
    const type = own(block, 'type');
    if (type === 'list') return Boolean(boundField(block));
    const keys = type === 'form' ? list(fields) : null;
    for (let i = 0; keys && i < keys.length; i++) {
      for (let j = 0; j < INTRO_KEYS.length; j++) if (keys[i] === INTRO_KEYS[j]) return formIntroBound(block);
    }
  } catch {}
  return false;
}

/** @param {any} a @param {any} b @param {unknown[]} path @param {number} depth @returns {boolean} */
function same(a, b, path = [], depth = 0) {
  if (is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  for (let i = 0; i < depth; i++) if (path[i] === a) return fault();
  let proto;
  try {
    proto = getPrototypeOf(a) === getPrototypeOf(b);
  } catch {
    return fault();
  }
  const x = data(a), y = data(b), keys = ownKeys(x.bag);
  if (!proto || x.size !== y.size) return false;
  put(path, depth, a);
  for (let i = 0; i < keys.length; i++) {
    if (!hasOwn(y.bag, keys[i]) || !same(x.bag[keys[i]], y.bag[keys[i]], path, depth + 1)) return false;
  }
  return true;
}

/** Both arguments have passed the patch's data checks. @param {unknown} stored @param {unknown} proposed */
export function sameData(stored, proposed) {
  try {
    return same(stored, proposed);
  } catch {
    return false;
  }
}

function onlyTextChanges(old, next, editable) {
  const fine = (key) => (hasOwn(old, key) === hasOwn(next, key) && same(old[key], next[key])) ||
    (hasOwn(editable, key) && (!hasOwn(next, key) || editable[key](next[key])));
  const before = ownKeys(old), after = ownKeys(next);
  for (let i = 0; i < before.length; i++) if (!fine(before[i])) return false;
  for (let i = 0; i < after.length; i++) if (!hasOwn(old, after[i]) && !fine(after[i])) return false;
  return true;
}

const QUESTION_WORDS = create(null), SUBMIT_WORDS = freeze({ __proto__: null, label: visible });
for (let i = 0; i < LABEL_KEYS.length; i++) QUESTION_WORDS[LABEL_KEYS[i]] = visible;
QUESTION_WORDS.placeholder = optional;
freeze(QUESTION_WORDS);
const ITEM_KEYS = freeze({ __proto__: null, text: true, content: true, checked: true });

function questions(value, block) {
  const previous = list(own(block, 'questions')), next = list(value);
  if (!previous || !next || previous.length !== next.length) return false;
  for (let i = 0; i < next.length; i++) {
    if (!record(previous[i]) || !record(next[i])) {
      if (!same(previous[i], next[i])) return false;
      continue;
    }
    const a = data(previous[i]).bag, b = data(next[i]).bag;
    let dropped = false, named = false;
    for (let j = 0; j < LABEL_KEYS.length; j++) {
      dropped ||= hasOwn(a, LABEL_KEYS[j]) && !hasOwn(b, LABEL_KEYS[j]);
      named ||= visible(b[LABEL_KEYS[j]]);
    }
    if ((dropped && !named) || !onlyTextChanges(a, b, QUESTION_WORDS)) return false;
  }
  return true;
}

function submit(value, block) {
  const old = own(block, 'submit');
  if (!record(old)) return visible(value);
  if (!record(value)) return false;
  const a = data(old).bag, b = data(value).bag;
  return (!hasOwn(a, 'label') || hasOwn(b, 'label')) && onlyTextChanges(a, b, SUBMIT_WORDS);
}

const itemWords = (value) => isFinite(value) || (typeof value === 'string' && value === cleanWords(value));

/** Keys of `from` outside ITEM_KEYS; -1 when `match` and one differs in `to`. */
function extras(from, to, match) {
  const keys = ownKeys(from);
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    if (hasOwn(ITEM_KEYS, keys[i])) continue;
    if (match && (!hasOwn(to, keys[i]) || !same(from[keys[i]], to[keys[i]]))) return -1;
    count++;
  }
  return count;
}

function validItem(value, old) {
  if (!record(value)) return itemWords(value) && Boolean(listItem(value).text);
  const next = data(value).bag;
  if (hasOwn(next, 'checked') && typeof next.checked !== 'boolean') return false;
  const previous = record(old) ? data(old).bag : create(null);
  if (!record(old) && old !== undefined) previous.text = old;
  const count = extras(next, previous, true);
  if (count < 0 || count !== extras(previous, next, false)) return false;
  for (let i = 0; i < WORD_KEYS.length; i++) {
    const key = WORD_KEYS[i];
    if (hasOwn(next, key) && !itemWords(next[key]) && !(hasOwn(previous, key) && same(previous[key], next[key])))
      return false;
  }
  const { text, lists } = listItem(next);
  return Boolean(text || lists.length);
}

function items(value, block) {
  const next = list(value), previous = list(own(block, 'items')) ?? [];
  if (!next) return false;
  // Each carried-over structure or legacy row needs its own source. Reassign a source if two rows could use it.
  const candidates = [];
  for (let i = 0; i < next.length; i++) {
    if (validItem(next[i])) continue;
    const sources = [];
    for (let j = 0; j < previous.length; j++) {
      if (same(previous[j], next[i]) || validItem(next[i], previous[j])) put(sources, sources.length, j);
    }
    put(candidates, candidates.length, sources);
  }
  const claimed = create(null);
  function assign(index, seen) {
    const sources = candidates[index];
    for (let i = 0; i < sources.length; i++) {
      if (!hasOwn(claimed, sources[i])) return (claimed[sources[i]] = index, true);
    }
    for (let i = 0; i < sources.length; i++) {
      if (hasOwn(seen, sources[i])) continue;
      seen[sources[i]] = true;
      if (assign(claimed[sources[i]], seen)) return (claimed[sources[i]] = index, true);
    }
    return false;
  }
  for (let i = 0; i < candidates.length; i++) if (!assign(i, create(null))) return false;
  return true;
}

/** Frozen checks with no prototype; a fault answers false. @param {Record<string, Function>} checks */
function guarded(checks) {
  const out = create(null), keys = /** @type {string[]} */ (ownKeys(checks));
  for (let i = 0; i < keys.length; i++) {
    const check = checks[keys[i]];
    out[keys[i]] = (value, block) => {
      try {
        return check(value, block) === true;
      } catch {
        return false;
      }
    };
  }
  return freeze(out);
}

export const COLLECTION_FIELDS = freeze({
  __proto__: null,
  list: guarded({ items, ordered: (value) => typeof value === 'boolean', start: isSafeInteger }),
  form: guarded({ title: optional, intro: optional, text: optional, description: optional, questions, submit }),
});
