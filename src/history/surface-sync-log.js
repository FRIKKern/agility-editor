import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {Readonly<Record<string, unknown>>} Fields */
/** @typedef {Readonly<{ rev: number, doc: Readonly<{ fields: Fields }> }>} State */
/** @typedef {Readonly<{ rev: number }>} Watermark */
/** @typedef {Readonly<Record<Surface, Watermark>>} Watermarks */
/** @typedef {Readonly<{ latestKnownRev: number, watermarks: Watermarks, history: readonly State[] }>} SyncLog */
/** @typedef {Readonly<{ field: string, before?: unknown, after?: unknown }>} Delta */
/** @typedef {Readonly<{ surface: Surface, ackRev: number, currentRev: number, deltas: readonly Delta[] }>} Drift */

const surfaces = TIER1_SURFACE_IDS.toSorted();

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw Object.assign(new TypeError(`${path}: ${message}`), { code, path });
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => !Array.isArray(value) && isDataRecord(value);

/** @param {unknown} value @param {string} path */
function record(value, path) {
  if (!isRecord(value)) refuse('sync-data', path, 'expected a plain record');
  return value;
}

/** @param {object} value @param {PropertyKey} key @param {string} path @returns {unknown} */
function own(value, key, path) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (!entry) return undefined;
  if (!entry.enumerable || !Object.hasOwn(entry, 'value')) refuse('sync-data', path, 'expected a data property');
  return entry.value;
}

/** @param {object} value @param {string} path */
function keysOf(value, path) {
  const keys = Reflect.ownKeys(value);
  if (!keys.every((key) => typeof key === 'string')) refuse('sync-data', path, 'expected string keys');
  return keys.sort();
}

/** @param {unknown} value @param {string} path */
function itemsOf(value, path) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    refuse('sync-data', path, 'expected a standard array');
  // Enumerate present keys first so a sparse length never determines work or allocation.
  const keys = Reflect.ownKeys(value);
  const length = Object.getOwnPropertyDescriptor(value, 'length').value;
  if (keys.length !== length + 1 || keys.pop() !== 'length' || !keys.every((key, i) => key === String(i)))
    refuse('sync-data', path, 'expected a dense array of data properties');
  return keys.map((key) => own(value, key, `${path}.${String(key)}`));
}

/** @param {unknown} value @param {string} path @param {Set<object>} ancestors @returns {unknown} */
function copyValue(value, path, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  if (typeof value !== 'object' || ancestors.has(value)) refuse('sync-data', path, 'expected acyclic JSON data');
  ancestors.add(value);
  const copy = Array.isArray(value)
    ? itemsOf(value, path).map((item, i) => copyValue(item, `${path}.${i}`, ancestors))
    : Object.fromEntries(keysOf(record(value, path), path).map((key) => {
      const at = `${path}.${key}`;
      return [key, copyValue(own(value, key, at), at, ancestors)];
    }));
  ancestors.delete(value);
  return Object.freeze(copy);
}

/** @param {unknown} value @param {string} path */
function revision(value, path) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    refuse('sync-rev', path, 'expected a nonnegative safe integer revision');
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @param {string} path @returns {State} */
function stateOf(value, path) {
  const state = record(value, path);
  const rev = revision(own(state, 'rev', `${path}.rev`), `${path}.rev`);
  const doc = record(own(state, 'doc', `${path}.doc`), `${path}.doc`);
  const at = `${path}.doc.fields`;
  const fields = /** @type {Fields} */ (copyValue(record(own(doc, 'fields', at), at), at, new Set()));
  if (!Object.keys(fields).every(segment)) refuse('sync-data', at, 'expected nested fields');
  return Object.freeze({ rev, doc: Object.freeze({ fields }) });
}

/** @param {readonly State[]} history @param {number} rev @param {string} path */
function snapshotAt(history, rev, path) {
  if (rev > history.at(-1).rev) refuse('sync-future', path, 'revision exceeds the latest known revision');
  const state = history.find((state) => state.rev === rev);
  if (!state) refuse('sync-unknown-rev', path, 'revision has no field snapshot');
  return state;
}

/** @param {readonly State[]} history @param {unknown} value @returns {Watermarks} */
function watermarksOf(history, value) {
  const path = 'watermarks';
  const input = record(value, path);
  const latest = Object.freeze({ rev: history.at(-1).rev });
  const watermarks = { email: latest, tui: latest, web: latest };
  if (Object.hasOwn(input, 'mail') && Object.hasOwn(input, 'email'))
    refuse('sync-alias', path, 'mail and email designate the same surface');
  for (const key of keysOf(input, path)) {
    const at = `${path}.${key}`;
    const surface = surfaceOf(key, at);
    const watermark = record(own(input, key, at), at);
    const rev = revision(own(watermark, 'rev', `${at}.rev`), `${at}.rev`);
    snapshotAt(history, rev, `${at}.rev`);
    watermarks[surface] = Object.freeze({ rev });
  }
  return Object.freeze(watermarks);
}

/** @param {readonly State[]} history @param {Watermarks} watermarks @returns {SyncLog} */
function logOf(history, watermarks) {
  const oldest = Math.min(...surfaces.map((surface) => watermarks[surface].rev));
  return Object.freeze({ latestKnownRev: history.at(-1).rev, watermarks,
    history: Object.freeze(history.filter(({ rev }) => rev >= oldest)) });
}

/** @param {unknown} value @param {string} path */
function historyOf(value, path) {
  const history = itemsOf(value, path).map((state, i) => stateOf(state, `${path}.${i}`));
  if (history.some(({ rev }, i) => i > 0 && rev <= history[i - 1].rev))
    refuse('sync-order', path, 'snapshots must have strictly increasing revisions');
  return history;
}

/**
 * Start with { rev, doc: { fields } }. Options supply earlier snapshots in ascending history order
 * and a surface map of { rev } watermarks. Omitted surfaces start at the initial revision.
 * @param {unknown} initialState @param {unknown} [options] @returns {SyncLog}
 */
export function createSurfaceSyncLog(initialState, options = {}) {
  const state = stateOf(initialState, 'initialState');
  const input = record(options, 'options');
  const earlier = own(input, 'history', 'options.history');
  const history = historyOf(earlier === undefined ? [] : earlier, 'options.history');
  if (history.length && history.at(-1).rev >= state.rev)
    refuse('sync-order', 'options.history', 'history must precede the initial revision');
  history.push(state);
  const watermarks = own(input, 'watermarks', 'options.watermarks');
  return logOf(history, watermarksOf(history, watermarks === undefined ? {} : watermarks));
}

/** @param {unknown} value */
function readLog(value) {
  const log = record(value, 'log');
  const history = historyOf(own(log, 'history', 'log.history'), 'log.history');
  if (history.at(-1)?.rev !== revision(own(log, 'latestKnownRev', 'log.latestKnownRev'), 'log.latestKnownRev'))
    refuse('sync-order', 'log.history', 'history must end at the latest known revision');
  return { history, watermarks: watermarksOf(history, own(log, 'watermarks', 'log.watermarks')) };
}

/** Compare detached data. @param {unknown} a @param {unknown} b @returns {boolean} */
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) =>
    Object.hasOwn(b, key) && same(a[key], b[key]));
}

/** @param {readonly State[]} history @param {unknown} value @param {string} path */
function currentOf(history, value, path) {
  const head = history.at(-1);
  const current = stateOf(value, path);
  if (current.rev < head.rev) refuse('sync-regression', `${path}.rev`, 'current revision precedes the log head');
  if (current.rev === head.rev && !same(head.doc.fields, current.doc.fields))
    refuse('sync-conflict', path, 'field snapshot differs at the same revision');
  return current.rev === head.rev ? head : current;
}

/** @param {unknown} value @param {string} path */
function surfaceOf(value, path) {
  if (!isTier1Surface(value)) refuse('sync-surface', path, 'expected a Tier-1 surface');
  return normalizeSurfaceId(value);
}

/** Acknowledge a snapshot with { surface, rev }. Include currentDocState to record a newer source snapshot.
 * @param {SyncLog} log @param {unknown} ack @returns {SyncLog}
 */
export function recordSurfaceAck(log, ack) {
  const { history, watermarks } = readLog(log);
  const input = record(ack, 'ack');
  const surface = surfaceOf(own(input, 'surface', 'ack.surface'), 'ack.surface');
  const rev = revision(own(input, 'rev', 'ack.rev'), 'ack.rev');
  if (rev < watermarks[surface].rev) refuse('sync-regression', 'ack.rev', 'revision precedes the surface watermark');
  const state = own(input, 'currentDocState', 'ack.currentDocState');
  if (state !== undefined) {
    const current = currentOf(history, state, 'ack.currentDocState');
    if (current.rev > history.at(-1).rev) history.push(current);
  }
  snapshotAt(history, rev, 'ack.rev');
  return logOf(history, Object.freeze({ ...watermarks, [surface]: Object.freeze({ rev }) }));
}

/** @param {string} key */
const segment = (key) => fieldPath(key)?.length === 1;

/** @param {unknown} value */
function group(value) {
  if (!isRecord(value)) return;
  const keys = Object.keys(value);
  return keys.length && keys.every(segment) ? value : undefined;
}

/** @param {Fields} before @param {Fields} after @param {string} prefix @param {Delta[]} deltas */
function diff(before, after, prefix, deltas) {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const from = Object.hasOwn(before, key) ? before[key] : undefined;
    const to = Object.hasOwn(after, key) ? after[key] : undefined;
    if (same(from, to)) continue;
    const field = `${prefix}.${key}`;
    const beforeGroup = group(from), afterGroup = group(to);
    if ((from === undefined || beforeGroup) && (to === undefined || afterGroup)) {
      diff(beforeGroup ?? {}, afterGroup ?? {}, field, deltas);
    } else {
      deltas.push(Object.freeze({ field, ...(from === undefined ? {} : { before: from }),
        ...(to === undefined ? {} : { after: to }) }));
    }
  }
}

/** Report lagging surfaces and net deltas sorted by surface ID and field path. Arrays and records with
 * non-field keys compare as values. A surface can lag with no deltas. This read leaves the log at its head.
 * @param {SyncLog} log @param {unknown} currentDocState @returns {readonly Drift[]}
 */
export function detectStaleSurfaces(log, currentDocState) {
  const { history, watermarks } = readLog(log);
  const current = currentOf(history, currentDocState, 'currentDocState');
  return Object.freeze(surfaces.flatMap((surface) => {
    const ackRev = watermarks[surface].rev;
    if (ackRev === current.rev) return [];
    const { doc } = snapshotAt(history, ackRev, 'watermarks');
    /** @type {Delta[]} */ const deltas = [];
    diff(doc.fields, current.doc.fields, 'doc', deltas);
    deltas.sort((a, b) => a.field < b.field ? -1 : a.field > b.field ? 1 : 0);
    return [Object.freeze({ surface, ackRev, currentRev: current.rev, deltas: Object.freeze(deltas) })];
  }));
}
