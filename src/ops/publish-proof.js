import { copyData, isDataRecord } from '../model/intent.js';
import { validateFieldSchema } from './field-schema.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ docId: unknown, rev: unknown }} Scope */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const SURFACE_KEYS = new Set([...SURFACES, 'mail']);
const INVALID_SLOT = Symbol('invalid data slot');
/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;
/** @param {unknown} value @returns {value is string | number} */
const revision = (value) => named(value) || typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const surfaceName = (value) => value === 'mail' ? 'email' : value;

/** @param {Data} record @param {string} key @returns {unknown} */
function slot(record, key) {
  const entry = Object.getOwnPropertyDescriptor(record, key);
  if (!entry) return;
  return entry.enumerable && Object.hasOwn(entry, 'value') ? entry.value : INVALID_SLOT;
}

/** @param {unknown} value @param {string} path @param {Report} block @returns {Data | null} */
function snapshot(value, path, block) {
  let issuePath = path;
  let reason = 'Expected a JSON data record';
  try {
    if (!isDataRecord(value)) throw new TypeError(reason);
    return copyData(value, path, (at, message) => {
      issuePath = at;
      reason = message;
      throw new TypeError(message);
    });
  } catch {
    block('proof-data', issuePath, reason);
    return null;
  }
}

/** @template T @param {T} value @returns {Readonly<T>} */
function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {unknown} value @param {'stage1' | 'stage2'} path @param {Report} block @returns {Data} */
function stageMap(value, path, block) {
  if (path === 'stage2' && value == null) return {};
  if (!isDataRecord(value)) {
    block('proof-surfaces', path, 'Expected a Tier-1 surface map');
    return {};
  }
  if (Reflect.ownKeys(value).some((key) => typeof key !== 'string' || !SURFACE_KEYS.has(key))) {
    block('proof-surface', path, 'Expected only Web, Email and TUI');
  }
  const emailKey = Object.hasOwn(value, 'email') ? 'email' : 'mail';
  if (emailKey === 'email' && Object.hasOwn(value, 'mail')) {
    block('proof-surface', `${path}.email`, 'Supply one Email entry per stage');
    return { web: slot(value, 'web'), email: INVALID_SLOT, tui: slot(value, 'tui') };
  }
  return { web: slot(value, 'web'), email: slot(value, emailKey), tui: slot(value, 'tui') };
}

/** @param {Data} evidence @param {Scope} scope @param {string} surface
 * @param {string} path @param {Report} block @param {boolean} [required]
 */
function fence(evidence, scope, surface, path, block, required = true) {
  let current = true;
  for (const key of /** @type {const} */ (['docId', 'rev'])) {
    if (!required && !Object.hasOwn(evidence, key)) continue;
    const value = slot(evidence, key);
    if (!(key === 'rev' ? revision(value) : named(value)) || value !== scope[key]) {
      block('proof-scope', `${path}.${key}`, `Expected the current ${key}`);
      current = false;
    }
  }
  if (Object.hasOwn(evidence, 'surface')) {
    if (surfaceName(slot(evidence, 'surface')) !== surface) {
      block('proof-surface', `${path}.surface`, 'Evidence must cover this surface');
      current = false;
    } else evidence.surface = surface;
  }
  return current;
}

/** @param {unknown} value @param {Scope} scope @param {string} surface @param {Report} block */
function checkpoint(value, scope, surface, block) {
  const path = `stage1.${surface}`;
  const verdict = snapshot(value, path, block);
  if (!verdict) return null;
  const current = fence(verdict, scope, surface, path, block);
  if (slot(verdict, 'status') !== 'pass') {
    block('checkpoint-failed', `${path}.status`, 'The Safe Checkpoint needs a passing verdict');
    return null;
  }
  return current ? verdict : null;
}

/** @param {unknown} value @param {Scope} scope @param {string} surface @param {Report} block @param {Report} warn */
function overlay(value, scope, surface, block, warn) {
  if (value == null) return null;
  const path = `stage2.${surface}`;
  const status = isDataRecord(value) && slot(value, 'status');
  if (status === 'pending' || status === 'rejected') {
    warn(`taste-${status}`, path, 'Use the Safe Checkpoint for this surface');
    return null;
  }
  if (status !== 'approved') {
    block('taste-status', `${path}.status`, 'Expected a pending, rejected or approved Taste review');
    return null;
  }
  const review = snapshot(value, path, block);
  if (!review || !fence(review, scope, surface, path, block)) return null;

  const capture = slot(review, 'capture');
  if (!isDataRecord(capture) || !named(slot(capture, 'id'))) {
    block('taste-capture', `${path}.capture`, 'An approval requires an identified capture');
    return null;
  }
  const audit = slot(review, 'audit');
  const issues = isDataRecord(audit) && slot(audit, 'issues');
  if (!isDataRecord(audit) || slot(audit, 'ok') !== true || slot(audit, 'captureId') !== slot(capture, 'id')
    || (issues !== undefined && (!Array.isArray(issues) || issues.length !== 0))) {
    block('taste-audit', `${path}.audit`, 'An approval requires a passing audit for its capture');
    return null;
  }
  const currentCapture = fence(capture, scope, surface, `${path}.capture`, block, false);
  const currentAudit = fence(audit, scope, surface, `${path}.audit`, block, false);
  return currentCapture && currentAudit ? review : null;
}

/** @param {unknown} doc @param {Scope} scope @param {Report} block */
function fieldValues(doc, scope, block) {
  if (!isDataRecord(doc)) {
    block('proof-data', 'doc', 'Expected a document record');
    return null;
  }
  if (Object.hasOwn(doc, 'id') && slot(doc, 'id') !== scope.docId) {
    block('proof-scope', 'doc.id', 'Expected the current document ID');
  }
  if (Object.hasOwn(doc, '_rev') && slot(doc, '_rev') !== scope.rev) {
    block('proof-scope', 'doc._rev', 'Expected the current revision');
  }
  return snapshot(slot(doc, 'fields'), 'doc.fields', block);
}

/**
 * Assemble a proof for the current docId and rev from { docId, rev, doc, schema, stage1, stage2 }.
 * Supply doc.fields and its Document Field schema, even for a document with no fields. Each Stage 1
 * entry carries { docId, rev, status }. The optional Stage 2 map carries entries with status pending,
 * rejected or approved. Approved entries need the same docId and rev, capture { id }, and audit
 * { captureId, ok }. The audit must pass for that capture. Either map accepts mail as an alias for email.
 * An eligible bundle has a deterministic JSON payload. A blocked bundle has null stage and payload.
 * @param {unknown} input
 */
export function assemblePublishProof(input) {
  /** @type {Finding[]} */ const blockers = [];
  /** @type {Finding[]} */ const warnings = [];
  /** @type {Report} */ const block = (code, path, message) => { blockers.push({ code, path, message }); };
  /** @type {Report} */ const warn = (code, path, message) => { warnings.push({ code, path, message }); };
  const data = isDataRecord(input) ? input : {};
  const docId = slot(data, 'docId');
  const rawRev = slot(data, 'rev');
  const rev = rawRev === 0 ? 0 : revision(rawRev) ? rawRev : null;
  const scope = { docId, rev };
  if (!named(docId)) block('proof-scope', 'docId', 'Expected the current document ID');
  if (rev === null) block('proof-scope', 'rev', 'Expected the current revision');
  const fields = fieldValues(slot(data, 'doc'), scope, block);
  const schema = snapshot(slot(data, 'schema'), 'schema', block);
  if (schema) {
    for (const { code, path, message } of validateFieldSchema(schema)) {
      block(code, path ? `schema.${path}` : 'schema', message);
    }
  }

  const stage1 = stageMap(slot(data, 'stage1'), 'stage1', block);
  const stage2 = stageMap(slot(data, 'stage2'), 'stage2', block);
  const surfaces = Object.fromEntries(SURFACES.map((surface) => [surface, {
    checkpoint: checkpoint(stage1[surface], scope, surface, block),
    overlay: overlay(stage2[surface], scope, surface, block, warn),
  }]));
  const eligible = blockers.length === 0;
  const stage = eligible ? (Object.values(surfaces).some((entry) => entry.overlay) ? 2 : 1) : null;
  const canonicalPayload = eligible ? JSON.stringify({ version: 1, docId, rev, stage, doc: { fields }, schema,
    surfaces }) : null;
  return freezeData({ eligible, stage, rev, surfaces, blockers, warnings, canonicalPayload });
}
