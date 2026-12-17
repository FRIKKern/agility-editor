// Own-data reads for what callers hand the history: options, snapshots, their entries and their lists. Each value is
// read once by its own enumerable data properties: no getter or proxy trap result reaches the history, a key the
// value lacks never comes from Object.prototype, and a hole in a list never comes from Array.prototype. What a trap
// makes unreadable, an own accessor among them, is UNREADABLE, which the caller refuses.

/** What a value could not be read as. */
export const UNREADABLE = Symbol('unreadable');

const INDEX = /^(?:0|[1-9]\d*)$/;

/** @param {object} value @param {PropertyKey} key */
const own = (value, key) => Reflect.getOwnPropertyDescriptor(value, key);

/**
 * A record's own enumerable data, in an object with no prototype. A list, a primitive or null is no record;
 * undefined is an empty one, so an omitted options bag reads as no options.
 * @param {unknown} value @returns {Record<string, unknown> | typeof UNREADABLE}
 */
export function ownRecord(value) {
  /** @type {Record<string, unknown>} */ const data = Object.create(null);
  if (value === undefined) return data;
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return UNREADABLE;
    for (const key of Reflect.ownKeys(value)) {
      const entry = own(value, key);
      if (!entry?.enumerable) continue;
      if (!Object.hasOwn(entry, 'value')) return UNREADABLE;
      if (typeof key === 'string') data[key] = entry.value;
    }
    return data;
  } catch {
    return UNREADABLE;
  }
}

/**
 * A dense list's items. Its own length is a data property holding an index count; every own key is 'length' or a
 * canonical index below it, each an enumerable data property, so the work follows the own keys and never a claimed
 * length. A hole, an accessor, a stray key or a trap that throws makes the list UNREADABLE.
 * @param {unknown} value @returns {unknown[] | typeof UNREADABLE}
 */
export function ownList(value) {
  try {
    if (!Array.isArray(value)) return UNREADABLE;
    const keys = Reflect.ownKeys(value);
    const size = own(value, 'length');
    const length = size && Object.hasOwn(size, 'value') ? size.value : undefined;
    // Checked before any arithmetic: a proxy may claim a length that is an object or past every key it has.
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || length > 0xffffffff ||
      keys.length !== length + 1) return UNREADABLE;
    /** @type {unknown[]} */ const items = [];
    for (const key of keys) {
      if (key === 'length') continue;
      if (typeof key !== 'string' || !INDEX.test(key) || Number(key) >= length) return UNREADABLE;
      const entry = own(value, key);
      if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) return UNREADABLE;
      // Defined, not assigned: an index setter on Array.prototype never runs.
      Object.defineProperty(items, key, { value: entry.value, writable: true, enumerable: true, configurable: true });
    }
    return items;
  } catch {
    return UNREADABLE;
  }
}

/**
 * A selection copied from its own data: a falsy value is none (null). One whose section is no string, or whose ids
 * are not a dense list of strings, is UNREADABLE.
 * @param {unknown} value @returns {{ section: string, ids: string[] } | null | typeof UNREADABLE}
 */
export function ownSelection(value) {
  if (!value) return null;
  const data = ownRecord(value);
  if (data === UNREADABLE || typeof data.section !== 'string') return UNREADABLE;
  const ids = ownList(data.ids);
  if (ids === UNREADABLE || ids.some((id) => typeof id !== 'string')) return UNREADABLE;
  return { section: data.section, ids: /** @type {string[]} */ (ids) };
}

/**
 * A list of history entries, each rebuilt from its own string label, nonempty actor, boolean text flag, selections
 * and dense ops. One entry that cannot be read so makes the whole list UNREADABLE.
 * @param {unknown} value @returns {import('./stack.js').Entry[] | typeof UNREADABLE}
 */
export function ownEntries(value) {
  const list = ownList(value);
  if (list === UNREADABLE) return UNREADABLE;
  const entries = [];
  for (const item of list) {
    const data = ownRecord(item ?? null);
    if (data === UNREADABLE) return UNREADABLE;
    const { label, actor, text } = data;
    const before = ownSelection(data.before), after = ownSelection(data.after), ops = ownList(data.ops);
    if (typeof label !== 'string' || typeof actor !== 'string' || !actor || typeof text !== 'boolean' ||
      before === UNREADABLE || after === UNREADABLE || ops === UNREADABLE) return UNREADABLE;
    entries.push({ label, actor, text, before, after, ops });
  }
  return entries;
}
