// The Stage 2 gate across Tier 1: each surface's verified Stage 1 checkpoint and its three audit reports, and the
// rollback recipe back to those checkpoints. Evidence and matrices are read as own data through one reader per call:
// each (object, key) and each object's prototype is asked for once, however often a record is shared. Only a plain
// record (Object.prototype or a null prototype) holds fields; an own enumerable data property is a field, an absent or
// inherited key is missing, and a getter, a hidden key or a trap that throws is invalid. Every built-in is taken at
// load, and every output key is defined, so a page that replaces a member or plants a setter changes no answer.
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACES, TIER1_SURFACE_IDS } from '../model/surface-id.js';

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const freeze = Object.freeze, getPrototypeOf = Object.getPrototypeOf, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, trim = String.prototype.trim;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const OBJECT_PROTOTYPE = Object.prototype, MAX_LIST = 65535;

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {Readonly<{ digest: string, revision: string }>} Checkpoint */
/** @typedef {{ action: 'restore-checkpoint', surface: Surface, stage: 1 } & Checkpoint} RestoreStep */
/** @typedef {{ surface: Surface | null, code: 'checkpoint-unavailable' | 'unsupported-surface' }} RollbackBlocker */
/** @typedef {(object: object, key: string | symbol, ask: (object: any, key: any) => unknown) => unknown} Reader */

const MISSING = Symbol('missing data');
const INVALID = Symbol('invalid data');
const ALIAS_CONFLICT = Symbol('conflicting surface keys');
const SHAPE = Symbol('plain record'), LENGTH = Symbol('empty list');

/** @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }));
  return target;
}

/** @template T @param {T[]} list @param {T} value */
const append = (list, value) => put(list, list.length, value);

/** @type {readonly Surface[]} */
const IDS = freeze(TIER1_SURFACE_IDS.reduce((ids, id) => append(ids, id), /** @type {Surface[]} */ ([])));
const CHECKS = /** @type {const} */ (['parity', 'accessibility', 'bindings']);
const LEGACY = freeze(IDS.reduce((names, id) => put(names, id, TIER1_SURFACES[id].legacyId), { __proto__: null }));

/** A reader that asks each (object, key) once per call and keeps the answer, a throw kept as INVALID.
 * @returns {Reader} */
function readerOf() {
  const objects = new SavedMap();
  return (object, key, ask) => {
    let fields = apply(mapGet, objects, [object]);
    if (fields === undefined) apply(mapSet, objects, [object, fields = new SavedMap()]);
    if (apply(mapHas, fields, [key])) return apply(mapGet, fields, [key]);
    let value;
    try {
      value = ask(object, key);
    } catch {
      value = INVALID;
    }
    apply(mapSet, fields, [key, value]);
    return value;
  };
}

/** @param {object} record */
const plain = (record) => {
  const proto = getPrototypeOf(record);
  return proto === OBJECT_PROTOTYPE || proto === null;
};

/** @param {object} record @param {string} key */
function field(record, key) {
  const found = describe(record, key);
  if (found === undefined) return MISSING;
  return found.enumerable === true && hasOwn(found, 'value') ? found.value : INVALID;
}

/** @param {Reader} read @param {unknown} record @param {string} key */
function own(read, record, key) {
  if (record === null || typeof record !== 'object' || read(record, SHAPE, plain) !== true) return INVALID;
  return read(record, key, field);
}

/** @param {Reader} read @param {unknown} record @param {Surface} surface */
function surfaceRow(read, record, surface) {
  const canonical = own(read, record, surface);
  const legacyId = LEGACY[surface];
  if (legacyId === surface) return canonical;
  const legacy = own(read, record, legacyId);
  if (canonical === MISSING) return legacy;
  if (legacy === MISSING) return canonical;
  if (canonical === INVALID || legacy === INVALID) return INVALID;
  return ALIAS_CONFLICT;
}

/** @param {unknown} value @returns {value is string} */
function named(value) {
  return typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;
}

/** @param {Reader} read @param {unknown} value @returns {Checkpoint | null} */
function checkpointOf(read, value) {
  const digest = own(read, value, 'digest');
  const revision = own(read, value, 'revision');
  return named(digest) && named(revision) ? freeze(put(put({}, 'digest', digest), 'revision', revision)) : null;
}

/** @param {unknown} list */
function emptyLength(list) {
  if (!isArray(list)) return false;
  const found = describe(/** @type {object} */ (list), 'length');
  if (found === undefined || !hasOwn(found, 'value')) return false;
  const length = found.value;
  return isSafeInteger(length) && length >= 0 && length <= MAX_LIST && length === 0;
}

/** @param {Reader} read @param {unknown} value */
function emptyIssues(read, value) {
  return value !== null && typeof value === 'object' && read(value, LENGTH, emptyLength) === true;
}

/** @param {Reader} read @param {unknown} report @param {Surface} surface */
function passes(read, report, surface) {
  if (own(read, report, 'ok') !== true || !emptyIssues(read, own(read, report, 'issues'))) return false;
  const declared = own(read, report, 'surface');
  return declared === MISSING || (isTier1Surface(declared) && normalizeSurfaceId(declared) === surface);
}

/** @param {Reader} read @param {Surface} surface @param {unknown} evidence */
function inspectSurface(read, surface, evidence) {
  const row = surfaceRow(read, evidence, surface);
  const reference = own(read, row, 'checkpoint');
  const checkpoint = checkpointOf(read, reference);
  const reports = own(read, row, 'checks');
  /** @type {Record<string, boolean>} */ const checks = {};
  /** @type {string[]} */ const blockers = [];
  if (row === ALIAS_CONFLICT) append(blockers, 'surface-alias-conflict');
  else if (row === MISSING || reference === MISSING) append(blockers, 'checkpoint-missing');
  else if (!checkpoint) append(blockers, 'checkpoint-invalid');
  for (let at = 0; at < CHECKS.length; at += 1) {
    const check = CHECKS[at], ok = passes(read, own(read, reports, check), surface);
    put(checks, check, ok);
    if (!ok) append(blockers, check);
  }
  return freeze(put(put(put({}, 'checkpoint', checkpoint), 'checks', freeze(checks)), 'blockers', freeze(blockers)));
}

/**
 * Evaluate one Stage 2 proposal across Tier 1. Key evidence by web, email (or mail), and tui.
 * Each row has a verified Stage 1 `checkpoint: { digest, revision }` with nonempty string identifiers,
 * and `checks: { parity, accessibility, bindings }` for the proposed artifact. Each report must
 * explicitly supply `ok: true` and `issues: []`. A report with a surface token must match its row.
 * The caller supplies the audit results and verified checkpoint identities. The matrix snapshots their status.
 * @param {unknown} evidence
 */
export function buildStageMatrix(evidence) {
  const read = readerOf(), surfaces = {};
  let ready = true;
  for (let at = 0; at < IDS.length; at += 1) {
    const id = IDS[at], row = inspectSurface(read, id, evidence);
    put(surfaces, id, row);
    if (row.blockers.length !== 0) ready = false;
  }
  return freeze(put(put({}, 'surfaces', freeze(surfaces)), 'ready', ready));
}

/** Any Tier-1 blocker holds promotion on every surface. Recheck the rows when reading a matrix.
 * @param {unknown} matrix @param {unknown} surface
 */
export function canPromoteSurface(matrix, surface) {
  if (!isTier1Surface(surface)) return false;
  const read = readerOf(), surfaces = own(read, matrix, 'surfaces');
  for (let at = 0; at < IDS.length; at += 1) {
    const row = surfaceRow(read, surfaces, IDS[at]);
    const checks = own(read, row, 'checks');
    if (checkpointOf(read, own(read, row, 'checkpoint')) === null) return false;
    for (let check = 0; check < CHECKS.length; check += 1) if (own(read, checks, CHECKS[check]) !== true) return false;
  }
  return true;
}

/** @param {boolean} ok @param {RestoreStep[]} steps @param {RollbackBlocker[]} blockers */
const plan = (ok, steps, blockers) => put(put(put({}, 'ok', ok), 'steps', steps), 'blockers', blockers);

/** @param {Surface | null} surface @param {RollbackBlocker['code']} code @returns {RollbackBlocker} */
const blocker = (surface, code) => /** @type {RollbackBlocker} */ (put(put({}, 'surface', surface), 'code', code));

/**
 * Plan restoration by exact checkpoint identity. Omit the surface or pass `all` for an atomic Tier-1 plan.
 * The caller resolves and verifies every listed digest and revision before applying the restore steps.
 * @param {unknown} matrix @param {unknown} [surface]
 * @returns {{ ok: boolean, steps: RestoreStep[], blockers: RollbackBlocker[] }}
 */
export function planStageRollback(matrix, surface = 'all') {
  if (surface !== 'all' && !isTier1Surface(surface)) {
    return plan(false, [], append([], blocker(null, 'unsupported-surface')));
  }
  const targets = surface === 'all' ? IDS : [normalizeSurfaceId(surface)];
  const read = readerOf(), rows = own(read, matrix, 'surfaces');
  /** @type {RestoreStep[]} */ const steps = [];
  /** @type {RollbackBlocker[]} */ const blockers = [];
  for (let at = 0; at < targets.length; at += 1) {
    const id = targets[at], checkpoint = checkpointOf(read, own(read, surfaceRow(read, rows, id), 'checkpoint'));
    if (checkpoint === null) append(blockers, blocker(id, 'checkpoint-unavailable'));
    else {
      const step = put(put(put({}, 'action', 'restore-checkpoint'), 'surface', id), 'stage', 1);
      append(steps, put(put(step, 'digest', checkpoint.digest), 'revision', checkpoint.revision));
    }
  }
  return plan(blockers.length === 0, blockers.length ? [] : steps, blockers);
}
