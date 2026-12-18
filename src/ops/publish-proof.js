// Input is read as own data: an accessor or a throwing or revoked proxy is no value, and a polluted prototype gives
// none. Built-ins are taken at load and the payload is written here, so no toJSON runs. copyData and
// validateFieldSchema still call live built-ins; the schema check reads copyData's copy.
import { copyData } from '../model/intent.js';
import { validateFieldSchema } from './field-schema.js';

const GLOBAL = globalThis;
const SavedReflect = GLOBAL.Reflect, SavedObject = GLOBAL.Object, SavedArray = GLOBAL.Array;
const SavedNumber = GLOBAL.Number, SavedJSON = GLOBAL.JSON, apply = SavedReflect.apply;
const ownKeys = SavedReflect.ownKeys, describe = SavedObject.getOwnPropertyDescriptor;
const define = SavedObject.defineProperty, protoOf = SavedObject.getPrototypeOf, hasOwn = SavedObject.hasOwn;
const freeze = SavedObject.freeze, ObjectPrototype = SavedObject.prototype, isArray = SavedArray.isArray;
const isSafeInteger = SavedNumber.isSafeInteger, stringify = SavedJSON.stringify, trim = GLOBAL.String.prototype.trim;

const SURFACES = ['web', 'email', 'tui'], SCOPE_KEYS = ['docId', 'rev'];
const INVALID_SLOT = apply(GLOBAL.Symbol, undefined, ['invalid data slot']);

const put = (target, key, value) => apply(define, SavedObject, [target, key,
  { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
const named = (value) => typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;
const revision = (value) => named(value)
  || typeof value === 'number' && apply(isSafeInteger, SavedNumber, [value]) && value >= 0;
const surfaceName = (value) => value === 'mail' ? 'email' : value;

function attempt(fn, self, args, fallback) {
  try {
    return apply(fn, self, args);
  } catch {
    return fallback;
  }
}
const isRecord = (value) => value !== null && typeof value === 'object'
  && ((proto) => proto === ObjectPrototype || proto === null)(attempt(protoOf, SavedObject, [value], INVALID_SLOT));
const entryOf = (record, key) => attempt(describe, SavedObject, [record, key], INVALID_SLOT);
const has = (record, key) => entryOf(record, key) !== undefined;
function slot(record, key) {
  const entry = entryOf(record, key);
  if (entry === undefined || entry === INVALID_SLOT) return entry;
  return entry.enumerable === true && apply(hasOwn, SavedObject, [entry, 'value']) ? entry.value : INVALID_SLOT;
}

function snapshot(value, path, block) {
  let issuePath = path, reason = 'Expected a JSON data record';
  try {
    if (!isRecord(value)) throw INVALID_SLOT;
    return copyData(value, path, (at, message) => {
      issuePath = at;
      reason = message;
      throw INVALID_SLOT;
    });
  } catch {
    block('proof-data', issuePath, reason);
    return null;
  }
}

function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    const keys = apply(ownKeys, SavedReflect, [value]);
    for (let i = 0; i < keys.length; i++) freezeData(slot(value, keys[i]));
    apply(freeze, SavedObject, [value]);
  }
  return value;
}

function json(value) {
  if (value === null || typeof value !== 'object') return apply(stringify, SavedJSON, [value]);
  const list = apply(isArray, SavedArray, [value]), keys = apply(ownKeys, SavedReflect, [value]);
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], item = typeof key === 'string' ? slot(value, key) : undefined;
    if (key === 'length' && list || item === undefined) continue;
    out += (out ? ',' : '') + (list ? '' : `${apply(stringify, SavedJSON, [key])}:`) + json(item);
  }
  return list ? `[${out}]` : `{${out}}`;
}

function stageMap(value, path, block) {
  const none = { web: undefined, email: undefined, tui: undefined };
  if (path === 'stage2' && value == null) return none;
  const keys = isRecord(value) ? attempt(ownKeys, SavedReflect, [value], null) : null;
  if (!keys) {
    block('proof-surfaces', path, 'Expected a Tier-1 surface map');
    return none;
  }
  let email = false, mail = false, other = false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === 'email') email = true;
    else if (key === 'mail') mail = true;
    else if (key !== 'web' && key !== 'tui') other = true;
  }
  if (other) block('proof-surface', path, 'Expected only Web, Email and TUI');
  if (email && mail) {
    block('proof-surface', `${path}.email`, 'Supply one Email entry per stage');
    return { web: slot(value, 'web'), email: INVALID_SLOT, tui: slot(value, 'tui') };
  }
  return { web: slot(value, 'web'), email: slot(value, email ? 'email' : 'mail'), tui: slot(value, 'tui') };
}

function fence(evidence, scope, surface, path, block, required = true) {
  let current = true;
  for (let i = 0; i < SCOPE_KEYS.length; i++) {
    const key = SCOPE_KEYS[i];
    if (!required && !has(evidence, key)) continue;
    const value = slot(evidence, key);
    if (!(key === 'rev' ? revision(value) : named(value)) || value !== scope[key]) {
      block('proof-scope', `${path}.${key}`, `Expected the current ${key}`);
      current = false;
    }
  }
  if (has(evidence, 'surface')) {
    if (surfaceName(slot(evidence, 'surface')) !== surface) {
      block('proof-surface', `${path}.surface`, 'Evidence must cover this surface');
      current = false;
    } else put(evidence, 'surface', surface);
  }
  return current;
}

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

function overlay(value, scope, surface, block, warn) {
  if (value == null) return null;
  const path = `stage2.${surface}`;
  const status = isRecord(value) && slot(value, 'status');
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
  if (!isRecord(capture) || !named(slot(capture, 'id'))) {
    block('taste-capture', `${path}.capture`, 'An approval requires an identified capture');
    return null;
  }
  const audit = slot(review, 'audit');
  const issues = isRecord(audit) && slot(audit, 'issues');
  if (!isRecord(audit) || slot(audit, 'ok') !== true || slot(audit, 'captureId') !== slot(capture, 'id')
    || (issues !== undefined && (!apply(isArray, SavedArray, [issues]) || issues.length !== 0))) {
    block('taste-audit', `${path}.audit`, 'An approval requires a passing audit for its capture');
    return null;
  }
  const currentCapture = fence(capture, scope, surface, `${path}.capture`, block, false);
  const currentAudit = fence(audit, scope, surface, `${path}.audit`, block, false);
  return currentCapture && currentAudit ? review : null;
}

function fieldValues(doc, scope, block) {
  if (!isRecord(doc)) {
    block('proof-data', 'doc', 'Expected a document record');
    return null;
  }
  if (has(doc, 'id') && slot(doc, 'id') !== scope.docId) {
    block('proof-scope', 'doc.id', 'Expected the current document ID');
  }
  if (has(doc, '_rev') && slot(doc, '_rev') !== scope.rev) {
    block('proof-scope', 'doc._rev', 'Expected the current revision');
  }
  return snapshot(slot(doc, 'fields'), 'doc.fields', block);
}

/**
 * A proof for the current docId and rev from { docId, rev, doc, schema, stage1, stage2 }: doc.fields and its schema,
 * Stage 1 entries { docId, rev, status }, optional Stage 2 entries pending, rejected or approved (same docId and rev,
 * capture { id }, a passing audit { captureId, ok }). Either map takes mail for email. An eligible bundle has a
 * deterministic JSON payload; a blocked one has null stage and payload. @param {unknown} input
 */
export function assemblePublishProof(input) {
  /** @type {object[]} */ const blockers = [], warnings = [];
  const block = (code, path, message) => put(blockers, blockers.length, { code, path, message });
  const warn = (code, path, message) => put(warnings, warnings.length, { code, path, message });
  const data = isRecord(input) ? input : {};
  const docId = slot(data, 'docId');
  const rawRev = slot(data, 'rev');
  const rev = rawRev === 0 ? 0 : revision(rawRev) ? rawRev : null;
  const scope = { docId, rev };
  if (!named(docId)) block('proof-scope', 'docId', 'Expected the current document ID');
  if (rev === null) block('proof-scope', 'rev', 'Expected the current revision');
  const fields = fieldValues(slot(data, 'doc'), scope, block);
  const schema = snapshot(slot(data, 'schema'), 'schema', block);
  if (schema) {
    const found = validateFieldSchema(schema);
    for (let i = 0; i < found.length; i++) {
      const { code, path, message } = found[i];
      block(code, path ? `schema.${path}` : 'schema', message);
    }
  }

  const stage1 = stageMap(slot(data, 'stage1'), 'stage1', block);
  const stage2 = stageMap(slot(data, 'stage2'), 'stage2', block);
  /** @type {Record<string, any>} */ const surfaces = {};
  let overlaid = false;
  for (let i = 0; i < SURFACES.length; i++) {
    const surface = SURFACES[i], entry = {
      checkpoint: checkpoint(stage1[surface], scope, surface, block),
      overlay: overlay(stage2[surface], scope, surface, block, warn),
    };
    overlaid = overlaid || entry.overlay !== null;
    put(surfaces, surface, entry);
  }
  const eligible = blockers.length === 0;
  const stage = eligible ? (overlaid ? 2 : 1) : null;
  const canonicalPayload = eligible ? json({ version: 1, docId, rev, stage, doc: { fields }, schema,
    surfaces }) : null;
  return freezeData({ eligible, stage, rev, surfaces, blockers, warnings, canonicalPayload });
}
