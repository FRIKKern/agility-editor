import { fieldPath } from '../model/binding.js';
import { coerceFieldValue } from '../model/field-infer.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {import('../model/binding.js').FieldBinding['mode']} Mode */
/** @typedef {keyof typeof SLOT_MODES} Slot */
/** @typedef {'bind' | 'rebind' | 'unbind' | 'fallback'} Kind */
/** @typedef {Readonly<{ kind: Kind, elementId: string, fieldId: string, rev: number, surface: Surface,
 *   slot?: Slot, mode?: Mode, fallback?: string }>} BindingEvent */
/** @typedef {Omit<BindingEvent, 'surface'> & { surface: SurfaceInput }} BindingEventInput */
/** @typedef {Readonly<Record<Surface, boolean>>} Surfaces */
/** @typedef {Readonly<{ initialRev: number, latestRev: number, surfaces: Surfaces,
 *   events: readonly BindingEvent[] }>} BindingAuditLog */
/** @typedef {{ rev: number, events?: readonly BindingEventInput[] }} InitialState */
/** @typedef {{ surfaces?: Partial<Record<SurfaceInput, boolean>> }} Options */
/** @typedef {{ fieldId?: string, elementId?: string, surface?: SurfaceInput,
 *   minRev?: number, maxRev?: number }} Filter */

const SLOT_MODES = { title: ['text'], body: ['text', 'rich', 'value'], media: ['media'],
  caption: ['text'], action: ['link'], badge: ['text', 'value'] };
const MODES = ['text', 'rich', 'media', 'link', 'value'];
const KINDS = ['bind', 'rebind', 'unbind', 'fallback'];
const trusted = new WeakSet();

/** @param {string} path @param {string} message @returns {never} */
function refuse(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

/** @param {object} input @param {PropertyKey} key @param {string} path @returns {unknown} */
function dataValue(input, key, path) {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value'))
    refuse(path, 'expected an own enumerable data property');
  return descriptor.value;
}

/** @param {unknown} input @param {string} path @param {readonly string[]} [allowed] */
function record(input, path, allowed) {
  if (Array.isArray(input) || !isDataRecord(input)) refuse(path, 'expected a plain record');
  /** @type {Record<string, unknown>} */ const data = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || (allowed && !allowed.includes(key))) refuse(path, 'unexpected key');
    data[key] = dataValue(input, key, `${path}.${key}`);
  }
  return data;
}

/** @param {unknown} input @param {string} path */
function arrayKeys(input, path) {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype)
    refuse(path, 'expected a standard array');
  const length = Object.getOwnPropertyDescriptor(input, 'length').value;
  if (length && (!Object.hasOwn(input, 0) || !Object.hasOwn(input, length - 1)))
    refuse(path, 'expected a dense array');
  // Enumerate existing keys before any work proportional to the declared length.
  const keys = Reflect.ownKeys(input);
  if (keys.length !== length + 1 || keys.pop() !== 'length' || keys.some((key, i) => key !== String(i)))
    refuse(path, 'expected a dense array');
  return keys;
}

/** @param {unknown} value @param {string} path */
function revision(value, path) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    refuse(path, 'expected a nonnegative safe integer revision');
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @param {string} path */
function element(value, path) {
  if (typeof value !== 'string' || !value || value.trim() !== value || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value))
    refuse(path, 'expected a nonempty element ID');
  return value;
}

/** @param {unknown} value @param {string} path */
function field(value, path) {
  if (typeof value !== 'string' || !fieldPath(value)) refuse(path, 'expected a safe field path');
  return value;
}

/** @param {unknown} value @param {string} path */
function surfaceId(value, path) {
  if (!isTier1Surface(value)) refuse(path, 'expected a Tier-1 surface');
  return normalizeSurfaceId(value);
}

/** @param {unknown} input @returns {Surfaces} */
function surfaceScope(input) {
  const path = 'options.surfaces';
  const scope = { web: true, email: true, tui: true };
  if (input !== undefined) {
    const data = record(input, path, [...TIER1_SURFACE_IDS, 'mail']);
    if (Object.hasOwn(data, 'mail') && Object.hasOwn(data, 'email'))
      refuse(path, 'conflicting mail and email keys');
    for (const id of TIER1_SURFACE_IDS) scope[id] = false;
    for (const [key, allowed] of Object.entries(data)) {
      if (typeof allowed !== 'boolean') refuse(`${path}.${key}`, 'expected a boolean');
      scope[normalizeSurfaceId(key)] = allowed;
    }
  }
  return Object.freeze(scope);
}

/** @param {string} value @param {Surface} surface @param {string} path */
function checkLink(value, surface, path) {
  if (/[\p{Cf}\p{Cs}]|%(?![\da-f]{2})/iu.test(value)) refuse(path, 'expected a safe URL fallback');
  try {
    if (coerceFieldValue('url', value, surface) === value) return;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  refuse(path, 'expected a safe URL fallback');
}

/** @param {unknown} input @param {Surfaces} surfaces @param {number} floor @param {string} path
 * @returns {BindingEvent} */
function checkedEvent(input, surfaces, floor, path) {
  const data = record(input, path, ['kind', 'elementId', 'fieldId', 'rev', 'surface', 'slot', 'mode', 'fallback']);
  const { kind, slot, mode, fallback } = data;
  if (typeof kind !== 'string' || !KINDS.includes(kind)) refuse(`${path}.kind`, 'unsupported binding event');
  const rev = revision(data.rev, `${path}.rev`);
  if (rev < floor) refuse(`${path}.rev`, 'revision regression');
  const elementId = element(data.elementId, `${path}.elementId`);
  const fieldId = field(data.fieldId, `${path}.fieldId`);
  const surface = surfaceId(data.surface, `${path}.surface`);
  if (!surfaces[surface]) refuse(`${path}.surface`, 'surface is outside the audit scope');
  if (slot !== undefined && (typeof slot !== 'string' || !Object.hasOwn(SLOT_MODES, slot)))
    refuse(`${path}.slot`, 'expected a bindable slot');
  const modes = slot === undefined ? MODES : SLOT_MODES[/** @type {Slot} */ (slot)];
  if (mode !== undefined && (typeof mode !== 'string' || !modes.includes(mode)))
    refuse(`${path}.mode`, 'incompatible binding mode');
  if ((kind === 'fallback' || fallback !== undefined) && typeof fallback !== 'string')
    refuse(`${path}.fallback`, 'expected a string fallback');
  if (typeof fallback === 'string' && (slot === 'action' || mode === 'link'))
    checkLink(fallback, surface, `${path}.fallback`);
  return Object.freeze({ kind: /** @type {Kind} */ (kind), elementId, fieldId, rev, surface,
    ...(slot !== undefined && { slot: /** @type {Slot} */ (slot) }),
    ...(mode !== undefined && { mode: /** @type {Mode} */ (mode) }),
    ...(fallback !== undefined && { fallback: /** @type {string} */ (fallback) }) });
}

/** @param {number} initialRev @param {Surfaces} surfaces @param {BindingEvent[]} events @returns {BindingAuditLog} */
function logOf(initialRev, surfaces, events) {
  const log = Object.freeze({ initialRev, latestRev: events.at(-1)?.rev ?? initialRev, surfaces,
    events: Object.freeze(events) });
  trusted.add(log);
  return log;
}

/** @param {unknown} log @returns {BindingAuditLog} */
function checkedLog(log) {
  if (log === null || typeof log !== 'object' || !trusted.has(log)) refuse('log', 'expected a binding audit log');
  return /** @type {BindingAuditLog} */ (log);
}

/** Start at { rev, events? }. A supplied options.surfaces map includes only surfaces set to true.
 * @param {InitialState} initialState @param {Options} [options] @returns {BindingAuditLog} */
export function createBindingAuditLog(initialState, options = {}) {
  const { rev, events } = record(initialState, 'initialState', ['rev', 'events']);
  const initialRev = revision(rev, 'initialState.rev');
  const surfaces = surfaceScope(record(options, 'options', ['surfaces']).surfaces);
  if (events === undefined) return logOf(initialRev, surfaces, []);
  const path = 'initialState.events';
  let floor = initialRev;
  const history = arrayKeys(events, path).map((key) => {
    const at = `${path}.${String(key)}`;
    const event = checkedEvent(dataValue(/** @type {object} */ (events), key, at), surfaces, floor, at);
    floor = event.rev;
    return event;
  });
  return logOf(initialRev, surfaces, history);
}

/** Append an observed event. Equal revisions retain their insertion order.
 * @param {BindingAuditLog} log @param {BindingEventInput} event @returns {BindingAuditLog} */
export function appendBindingEvent(log, event) {
  const { initialRev, latestRev, surfaces, events } = checkedLog(log);
  const next = checkedEvent(event, surfaces, latestRev, 'event');
  return logOf(initialRev, surfaces, [...events, next]);
}

/** Match all supplied criteria in append order. Both revision bounds are inclusive.
 * @param {BindingAuditLog} log @param {Filter} [filter] @returns {readonly BindingEvent[]} */
export function queryBindingHistory(log, filter = {}) {
  const { events } = checkedLog(log);
  const data = record(filter, 'filter', ['fieldId', 'elementId', 'surface', 'minRev', 'maxRev']);
  const fieldId = data.fieldId === undefined ? undefined : field(data.fieldId, 'filter.fieldId');
  const elementId = data.elementId === undefined ? undefined : element(data.elementId, 'filter.elementId');
  const surface = data.surface === undefined ? undefined : surfaceId(data.surface, 'filter.surface');
  const min = data.minRev === undefined ? 0 : revision(data.minRev, 'filter.minRev');
  const max = data.maxRev === undefined ? Number.MAX_SAFE_INTEGER : revision(data.maxRev, 'filter.maxRev');
  if (min > max) refuse('filter', 'minRev must be at most maxRev');
  return Object.freeze(events.filter((event) => event.rev >= min && event.rev <= max
    && (fieldId === undefined || event.fieldId === fieldId)
    && (elementId === undefined || event.elementId === elementId)
    && (surface === undefined || event.surface === surface)));
}
