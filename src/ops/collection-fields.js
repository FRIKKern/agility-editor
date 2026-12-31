// A list's and a form's patchable fields (patch-block.js). Values may be proxies beside page code that replaced
// built-ins or polluted a prototype, so checks read own data with built-ins taken at load. An accessor, hole, cycle
// or throwing trap fails the check; the trap's throw is never passed on.
import { boundField } from '../model/bound-display.js';
import { FORM_INTRO_KEYS, FORM_LABEL_KEYS, formIntroBound } from '../model/form-words.js';
import { listItem } from '../model/list-items.js';

const { apply, construct, defineProperty, getOwnPropertyDescriptor, getPrototypeOf, ownKeys } = Reflect;
const { create, freeze, hasOwn, is } = Object;
const { isFinite, isSafeInteger } = Number;
const OBJECT = Object.prototype, isArray = Array.isArray, Unreadable = TypeError, exec = RegExp.prototype.exec;

/** A fresh TypeError, never what a trap threw. @returns {never} */
function fault() {
  throw construct(Unreadable, ['expected own data properties']);
}

/** Calls a saved built-in; a trap's throw faults. */
function read(fn, value, key) {
  try {
    return apply(fn, undefined, [value, key]);
  } catch {
    return fault();
  }
}
const slot = (value, key) => read(getOwnPropertyDescriptor, value, key);

/** Defines data: no prototype setter runs. */
const put = (on, key, value) =>
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));

/** An own data property; an accessor faults. */
function own(value, key) {
  const entry = slot(value, key);
  return entry === undefined ? undefined : hasOwn(entry, 'value') ? entry.value : fault();
}

/** Own enumerable data, read once, with no prototype. */
function data(value) {
  const bag = create(null), keys = read(ownKeys, value);
  let size = 0;
  for (let i = 0; i < keys.length; i++) {
    const entry = typeof keys[i] === 'string' ? slot(value, keys[i]) : undefined;
    if (!entry?.enumerable) continue;
    bag[keys[i]] = hasOwn(entry, 'value') ? entry.value : fault();
    size++;
  }
  return { bag, size };
}

function record(value) {
  if (value === null || typeof value !== 'object' || read(isArray, value)) return false;
  const proto = read(getPrototypeOf, value);
  return proto === OBJECT || proto === null;
}

/** A dense array's items, fresh; else null. @returns {any[] | null} */
function list(value) {
  if (!read(isArray, value)) return null;
  const length = own(value, 'length'), items = [];
  if (typeof length !== 'number' || !isSafeInteger(length) || length < 0 || length > 0xffffffff) fault();
  for (let i = 0; i < length; i++) {
    const entry = slot(value, i);
    put(items, i, entry && hasOwn(entry, 'value') ? entry.value : fault());
  }
  return items;
}

const LABEL_KEYS = freeze([...FORM_LABEL_KEYS]), INTRO_KEYS = freeze([...FORM_INTRO_KEYS]);
const WORD_KEYS = freeze(['text', 'content']);

// block-words.js: `visible` is hasText; `itemWords` holds when cleanWords keeps a string as is.
const WORD = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}\u2800]/u;
const UNCLEAN = /\p{Bidi_Control}|[\s\p{Cc}]{2}|(?! )[\s\p{Cc}]|^ | $/u;
const visible = (value) => typeof value === 'string' && apply(exec, WORD, [value]) !== null;
const itemWords = (value) => isFinite(value) || value === '' || (visible(value) && !apply(exec, UNCLEAN, [value]));

/** A deep copy of own data, records with no prototype. */
function plain(value, path = [], depth = 0) {
  if (value === null || typeof value !== 'object') return value;
  for (let i = 0; i < depth; i++) if (path[i] === value) fault();
  put(path, depth, value);
  const out = list(value) ?? data(value).bag, keys = ownKeys(out);
  for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length') out[keys[i]] = plain(out[keys[i]], path, depth + 1);
  return out;
}
const optional = (value) => typeof value === 'string';

export function boundCollectionEdit(block, fields) {
  try {
    const copy = plain(block), type = record(copy) ? copy.type : undefined;
    if (type === 'list') return !!boundField(copy);
    const keys = type === 'form' ? list(fields) : null;
    for (let i = 0; keys && i < keys.length; i++) {
      for (let j = 0; j < INTRO_KEYS.length; j++) if (keys[i] === INTRO_KEYS[j]) return formIntroBound(copy);
    }
  } catch {}
  return false;
}

function same(a, b, path = [], depth = 0) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return is(a, b);
  for (let i = 0; i < depth; i++) if (path[i] === a) return fault();
  const xs = list(a), ys = list(b);
  if (!xs !== !ys || (xs && xs.length !== ys.length)) return false;
  const proto = read(getPrototypeOf, a) === read(getPrototypeOf, b);
  const x = data(a), y = data(b), keys = ownKeys(x.bag);
  if (!proto || x.size !== y.size) return false;
  put(path, depth, a);
  for (let i = 0; i < keys.length; i++) {
    if (!hasOwn(y.bag, keys[i]) || !same(x.bag[keys[i]], y.bag[keys[i]], path, depth + 1)) return false;
  }
  return true;
}

/** Both have passed the patch's data checks. */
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
const NEW_QUESTION = freeze({ __proto__: null, id: visible, type: (value) => value === 'text', prompt: visible,
  placeholder: optional });
const ITEM_KEYS = freeze({ __proto__: null, text: true, content: true, checked: true });

/** Whether nothing but a question's words differ. */
function reworded(a, b) {
  let dropped = false, named = false;
  for (let j = 0; j < LABEL_KEYS.length; j++) {
    dropped ||= hasOwn(a, LABEL_KEYS[j]) && !hasOwn(b, LABEL_KEYS[j]);
    named ||= visible(b[LABEL_KEYS[j]]);
  }
  return !(dropped && !named) && onlyTextChanges(a, b, QUESTION_WORDS);
}

/** Whether `asked`, one of `next`, is a new text question: its words, and an id that no other has. */
function added(asked, old, next) {
  const keys = ownKeys(asked);
  let uses = 0;
  for (let i = 0; i < keys.length; i++) {
    if (!hasOwn(NEW_QUESTION, keys[i]) || !NEW_QUESTION[keys[i]](asked[keys[i]])) return false;
  }
  for (let i = 0; i < old.length; i++) if (old[i].id === asked.id) return false;
  for (let i = 0; i < next.length; i++) if (next[i].id === asked.id) uses++;
  return uses === 1 && hasOwn(asked, 'id') && hasOwn(asked, 'type') && hasOwn(asked, 'prompt');
}

/** The questions of a list, and what else it holds. */
function split(all) {
  const asked = [], others = [];
  for (let i = 0; i < all.length; i++) {
    if (record(all[i])) put(asked, asked.length, data(all[i]).bag);
    else put(others, others.length, all[i]);
  }
  return { asked, others };
}

/** Questions may be reworded, moved, taken out and added, but one is left. What is no question stays as it is. */
function questions(value, block) {
  // A form can be stored with null in their place: it has none yet, as one without the key.
  const stored = own(block, 'questions') ?? undefined;
  const previous = stored === undefined ? [] : list(stored), next = list(value);
  if (!previous || !next) return false;
  const old = split(previous), now = split(next), candidates = [];
  if (!same(old.others, now.others) || (!now.asked.length && (old.asked.length || stored === undefined))) return false;
  for (let i = 0; i < now.asked.length; i++) {
    const sources = [];
    for (let j = 0; j < old.asked.length; j++) {
      if (reworded(old.asked[j], now.asked[i])) put(sources, sources.length, j);
    }
    if (sources.length) put(candidates, candidates.length, sources);
    else if (!added(now.asked[i], old.asked, now.asked)) return false;
  }
  return distinct(candidates);
}

function submit(value, block) {
  const old = own(block, 'submit');
  if (!record(old)) return visible(value);
  if (!record(value)) return false;
  const a = data(old).bag, b = data(value).bag;
  return (!hasOwn(a, 'label') || hasOwn(b, 'label')) && onlyTextChanges(a, b, SUBMIT_WORDS);
}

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
  if (!record(value)) return itemWords(value) && !!listItem(value).text;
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
  const { text, lists } = listItem(plain(next));
  // An item that never had words can hold content only its children show. They are the same as before here.
  if (text || lists.length) return true;
  // Its hidden content must stay too.
  for (let i = 0; i < WORD_KEYS.length; i++) {
    const key = WORD_KEYS[i];
    if (hasOwn(previous, key) && !(hasOwn(next, key) && same(previous[key], next[key]))) return false;
  }
  return hasOwn(previous, 'children');
}

function items(value, block) {
  const next = list(value), previous = list(own(block, 'items')) ?? [];
  if (!next) return false;
  // Each carried-over structure or legacy row needs a source of its own.
  const candidates = [];
  for (let i = 0; i < next.length; i++) {
    if (validItem(next[i])) continue;
    const sources = [];
    for (let j = 0; j < previous.length; j++) {
      if (same(previous[j], next[i]) || validItem(next[i], previous[j])) put(sources, sources.length, j);
    }
    put(candidates, candidates.length, sources);
  }
  return distinct(candidates);
}

/** Whether each can have a source of its own, from the ones it could come from. @param {number[][]} candidates */
function distinct(candidates) {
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

/** Frozen checks with no prototype; a fault answers false. */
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
