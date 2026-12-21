// How surface-diff.js reads one stage's snapshot: copied once through the call's reader (surface-diff-read.js), then
// checked on that copy alone with indexed loops and tables of our own, so no Array, Map, Set, JSON or String member a
// page could swap decides a block, a binding, the reading order or the text two values compare by.
import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { apply, has, isList, own, ownKeysOf, push, put, reader, SavedJSON, sorted, stringify, trim }
  from './surface-diff-read.js';

/** @typedef {import('./surface-diff.js').Binding} Binding */
/** @typedef {import('./surface-diff.js').Block} Block */
/** @typedef {import('./surface-diff.js').Data} Data */
/** @typedef {import('./surface-diff.js').Side} Side */
/** @typedef {import('./surface-diff.js').Violation} Violation */
/** @typedef {import('./surface-diff.js').Visual} Visual */
/** @typedef {(path: string, message: string) => never} Invalid */
/** @typedef {{ readingOrder: string[], bindings: Binding[], visual: Visual }} Evidence */
/** @typedef {{ blocks: Record<string, Block>, evidence: Evidence }} Read */

export const VISUAL_KEYS = /** @type {const} */ (['spacing', 'framing', 'layout']);
const MODES = ['text', 'rich', 'media', 'link', 'value'];

// A copy's keys are sorted. Array order and exact prose, including authored spacing, remain significant.
/** A copy's JSON text, keys in own order as JSON.stringify writes them; undefined for undefined.
 * @param {unknown} value @returns {string | undefined} */
export function canon(value) {
  if (value === null || typeof value !== 'object') return apply(stringify, SavedJSON, [value]);
  let out = '';
  if (isList(value)) {
    for (let i = 0; i < value.length; i++) out += `${i ? ',' : ''}${canon(value[i]) ?? 'null'}`;
    return `[${out}]`;
  }
  const keys = apply(ownKeysOf, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]);
    out += `${i ? ',' : ''}${apply(stringify, SavedJSON, [key])}:${canon(own(value, key))}`;
  }
  return `{${out}}`;
}

/** A fresh plain copy of a result built here, so no two results share an object and no record is null-prototype.
 * @template T @param {T} value @returns {T} */
export function plain(value) {
  if (value === null || typeof value !== 'object') return value;
  if (isList(value)) {
    /** @type {unknown[]} */ const to = [];
    for (let i = 0; i < value.length; i++) put(to, i, plain(value[i]));
    return /** @type {T} */ (/** @type {unknown} */ (to));
  }
  /** @type {Record<string, unknown>} */ const to = {};
  const keys = apply(ownKeysOf, undefined, [value]);
  for (let i = 0; i < keys.length; i++) put(to, keys[i], plain(own(value, /** @type {string} */ (keys[i]))));
  return /** @type {T} */ (/** @type {unknown} */ (to));
}

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && trim(value).length > 0;
/** @param {readonly unknown[]} list @param {unknown} value */
function includes(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** @param {unknown} rows @param {string} path @param {Invalid} invalid @returns {Binding[]} */
function readBindings(rows, path, invalid) {
  /** @type {Binding[]} */ const out = [];
  if (rows === undefined) return out;
  if (!isList(rows)) invalid(path, 'Expected a list of document field bindings.');
  const list = /** @type {unknown[]} */ (rows);
  /** @type {Record<string, Binding>} */ const fields = { __proto__: null };
  /** @type {string[]} */ const names = [];
  for (let index = 0; index < list.length; index++) {
    const row = list[index], at = `${path}[${index}]`, record = isDataRecord(row);
    const field = record ? own(row, 'field') : undefined, mode = record ? own(row, 'mode') : undefined;
    const fallback = record ? own(row, 'fallback') : undefined;
    if (!record || !fieldPath(field) || (mode !== undefined && (typeof mode !== 'string' || !includes(MODES, mode))) ||
        (fallback !== undefined && typeof fallback !== 'string')) {
      invalid(at, 'Expected a safe field path and valid binding metadata.');
    }
    const name = /** @type {string} */ (field);
    if (has(fields, name)) invalid(at, 'A field may appear only once per owner.');
    put(fields, name, row);
    push(names, name);
  }
  sorted(names);
  for (let i = 0; i < names.length; i++) push(out, fields[names[i]]);
  return out;
}

/** @param {unknown} value @param {string} path @param {Invalid} invalid @returns {Visual} */
function readVisual(value, path, invalid) {
  if (value === undefined) return /** @type {Visual} */ ({ __proto__: null });
  if (!isDataRecord(value)) invalid(path, 'Expected spacing, framing or layout evidence.');
  for (const key in value) {
    if (has(value, key) && !includes(VISUAL_KEYS, key)) invalid(path, 'Expected spacing, framing or layout evidence.');
  }
  return value;
}

/** Every block id once, and nothing else. @param {unknown} order @param {Record<string, Block>} blocks
 * @param {number} size */
function listsEach(order, blocks, size) {
  if (!isList(order) || order.length !== size) return false;
  /** @type {Record<string, true>} */ const met = { __proto__: null };
  for (let i = 0; i < order.length; i++) {
    const id = order[i];
    if (typeof id !== 'string' || !has(blocks, id) || has(met, id)) return false;
    put(met, id, true);
  }
  return true;
}

/** @param {ReturnType<typeof reader>} read @param {unknown} input @param {Side} side @param {Violation[]} violations
 * @returns {Read | null} */
export function readSnapshot(read, input, side, violations) {
  const malformed = { __proto__: null };
  /** @type {Invalid} */
  const invalid = (path, message) => {
    push(violations, { check: 'snapshot', code: 'invalid-snapshot', side, path, message });
    throw malformed;
  };
  try {
    const copied = read.copy(input);
    // A cycle, a non-JSON value, a step past the budget or a value past the depth is refused at its path; a value a
    // trap makes unreadable is refused as data at the snapshot, never thrown.
    if (!copied.ok) invalid(copied.path, copied.message);
    const data = copied.value;
    const rows = isDataRecord(data) ? own(data, 'blocks') : undefined;
    if (!isList(rows) || !rows.length) invalid('snapshot.blocks', 'Expected a nonempty block list.');
    const list = /** @type {unknown[]} */ (rows);

    /** @type {Record<string, Block>} */ const blocks = { __proto__: null };
    /** @type {string[]} */ const ids = [];
    for (let index = 0; index < list.length; index++) {
      const row = list[index], at = `snapshot.blocks[${index}]`;
      const id = isDataRecord(row) ? own(row, 'id') : undefined;
      if (!named(id) || has(blocks, id)) invalid(at, 'Each block needs a unique canonical ID.');
      const block = /** @type {Record<string, unknown>} */ (row), name = /** @type {string} */ (id);
      if (!has(block, 'prose')) invalid(`${at}.prose`, 'Supply canonical prose or null.');
      put(blocks, name, { id: name, prose: /** @type {Data} */ (block.prose),
        bindings: readBindings(own(block, 'bindings'), `${at}.bindings`, invalid),
        visual: readVisual(own(block, 'visual'), `${at}.visual`, invalid) });
      push(ids, name);
    }

    const record = /** @type {Record<string, unknown>} */ (data), listed = own(record, 'readingOrder');
    const order = listed === undefined ? ids : listed;
    if (!listsEach(order, blocks, ids.length)) {
      invalid('snapshot.readingOrder', 'Reading order must list every canonical ID once.');
    }
    const evidence = { readingOrder: /** @type {string[]} */ (order),
      bindings: readBindings(own(record, 'bindings'), 'snapshot.bindings', invalid),
      visual: readVisual(own(record, 'visual'), 'snapshot.visual', invalid) };
    return { blocks, evidence };
  } catch (error) {
    if (error !== malformed) {
      push(violations, { check: 'snapshot', code: 'invalid-snapshot', side, path: 'snapshot',
        message: 'Expected JSON data that can be read.' });
    }
    return null;
  }
}

