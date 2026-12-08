import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACES, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {Readonly<{ digest: string, revision: string }>} Checkpoint */
/** @typedef {{ action: 'restore-checkpoint', surface: Surface, stage: 1 } & Checkpoint} RestoreStep */
/** @typedef {{ surface: Surface | null, code: 'checkpoint-unavailable' | 'unsupported-surface' }} RollbackBlocker */

const CHECKS = /** @type {const} */ (['parity', 'accessibility', 'bindings']);
const MISSING = Symbol('missing data');
const INVALID = Symbol('invalid data');
const ALIAS_CONFLICT = Symbol('conflicting surface keys');

/** @param {unknown} record @param {string} key */
function own(record, key) {
  try {
    if (!isDataRecord(record)) return INVALID;
    const property = Object.getOwnPropertyDescriptor(record, key);
    if (!property) return MISSING;
    return Object.hasOwn(property, 'value') ? property.value : INVALID;
  } catch {
    return INVALID;
  }
}

/** @param {unknown} record @param {Surface} surface */
function surfaceRow(record, surface) {
  const canonical = own(record, surface);
  const { legacyId } = TIER1_SURFACES[surface];
  if (legacyId === surface) return canonical;
  const legacy = own(record, legacyId);
  if (canonical === MISSING) return legacy;
  if (legacy === MISSING) return canonical;
  if (canonical === INVALID || legacy === INVALID) return INVALID;
  return ALIAS_CONFLICT;
}

/** @param {unknown} value @returns {value is string} */
function named(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

/** @param {unknown} value @returns {Checkpoint | null} */
function checkpointOf(value) {
  const digest = own(value, 'digest');
  const revision = own(value, 'revision');
  return named(digest) && named(revision) ? Object.freeze({ digest, revision }) : null;
}

/** @param {unknown} value */
function emptyIssues(value) {
  try {
    return Array.isArray(value) && Object.getOwnPropertyDescriptor(value, 'length')?.value === 0;
  } catch {
    return false;
  }
}

/** @param {unknown} report @param {Surface} surface */
function passes(report, surface) {
  if (own(report, 'ok') !== true || !emptyIssues(own(report, 'issues'))) return false;
  const declared = own(report, 'surface');
  return declared === MISSING || (isTier1Surface(declared) && normalizeSurfaceId(declared) === surface);
}

/** @param {Surface} surface @param {unknown} evidence */
function inspectSurface(surface, evidence) {
  const row = surfaceRow(evidence, surface);
  const reference = own(row, 'checkpoint');
  const checkpoint = checkpointOf(reference);
  const reports = own(row, 'checks');
  const checks = Object.freeze({
    parity: passes(own(reports, 'parity'), surface),
    accessibility: passes(own(reports, 'accessibility'), surface),
    bindings: passes(own(reports, 'bindings'), surface),
  });
  const blockers = [];
  if (row === ALIAS_CONFLICT) blockers.push('surface-alias-conflict');
  else if (row === MISSING || reference === MISSING) blockers.push('checkpoint-missing');
  else if (!checkpoint) blockers.push('checkpoint-invalid');
  blockers.push(...CHECKS.filter((check) => !checks[check]));
  return Object.freeze({ checkpoint, checks, blockers: Object.freeze(blockers) });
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
  const surfaces = Object.freeze({
    web: inspectSurface('web', evidence),
    email: inspectSurface('email', evidence),
    tui: inspectSurface('tui', evidence),
  });
  return Object.freeze({ surfaces, ready: TIER1_SURFACE_IDS.every((surface) => !surfaces[surface].blockers.length) });
}

/** Any Tier-1 blocker holds promotion on every surface. Recheck the rows when reading a matrix.
 * @param {unknown} matrix @param {unknown} surface
 */
export function canPromoteSurface(matrix, surface) {
  if (!isTier1Surface(surface)) return false;
  const surfaces = own(matrix, 'surfaces');
  return TIER1_SURFACE_IDS.every((id) => {
    const row = surfaceRow(surfaces, id);
    const checks = own(row, 'checks');
    return checkpointOf(own(row, 'checkpoint')) !== null && CHECKS.every((check) => own(checks, check) === true);
  });
}

/**
 * Plan restoration by exact checkpoint identity. Omit the surface or pass `all` for an atomic Tier-1 plan.
 * The caller resolves and verifies every listed digest and revision before applying the restore steps.
 * @param {unknown} matrix @param {unknown} [surface]
 * @returns {{ ok: boolean, steps: RestoreStep[], blockers: RollbackBlocker[] }}
 */
export function planStageRollback(matrix, surface = 'all') {
  if (surface !== 'all' && !isTier1Surface(surface)) {
    return { ok: false, steps: [], blockers: [{ surface: null, code: 'unsupported-surface' }] };
  }
  const targets = surface === 'all' ? TIER1_SURFACE_IDS : [normalizeSurfaceId(surface)];
  const rows = own(matrix, 'surfaces');
  /** @type {RestoreStep[]} */ const steps = [];
  /** @type {RollbackBlocker[]} */ const blockers = [];
  for (const id of targets) {
    const checkpoint = checkpointOf(own(surfaceRow(rows, id), 'checkpoint'));
    if (checkpoint === null) blockers.push({ surface: id, code: 'checkpoint-unavailable' });
    else steps.push({ action: 'restore-checkpoint', surface: id, stage: 1, ...checkpoint });
  }
  return { ok: blockers.length === 0, steps: blockers.length ? [] : steps, blockers };
}
