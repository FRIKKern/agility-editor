// Own JSON data copied with built-ins taken at load; validateFieldSchema reads a deep-frozen schema copy.
import { validateFieldSchema } from './field-schema.js';

const GLOBAL = globalThis;
const { Reflect: Refl, Object: Obj, Array: Arr, Number: Num, Map: SafeMap } = GLOBAL;
const apply = Refl.apply, ownKeys = Refl.ownKeys, stringify = GLOBAL.JSON.stringify;
const { getOwnPropertyDescriptor: describe, defineProperty: define, getPrototypeOf: protoOf, hasOwn, freeze } = Obj;
const ObjProto = Obj.prototype, ArrProto = Arr.prototype, isArray = Arr.isArray;
const isSafeInteger = Num.isSafeInteger, trim = GLOBAL.String.prototype.trim, sort = ArrProto.sort;
const { get: mapGet, set: mapSet } = SafeMap.prototype;
const call = (fn, ...args) => apply(fn, undefined, args);

const SURFACES = ['web', 'email', 'tui'], SCOPE_KEYS = ['docId', 'rev'];
const MAP_KEYS = { __proto__: null, web: 1, email: 1, mail: 1, tui: 1 };
const ID = 'Expected the current document ID', REV = 'Expected the current revision';
const NONE = call(GLOBAL.Symbol, 'no data');

const report = (list) => (code, path, message) => put(list, list.length, { code, path, message }) && null;
const put = (target, key, value) => call(define, target, key,
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });
const named = (value) => typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;
const index = (value) => call(isSafeInteger, value) && value >= 0;
const revision = (value) => named(value) || typeof value === 'number' && index(value);

function attempt(fn, args, fallback) {
  try { return apply(fn, undefined, args); } catch { return fallback; }
}
const isRecord = (value) => value !== null && typeof value === 'object'
  && ((proto) => proto === ObjProto || proto === null)(attempt(protoOf, [value], NONE));
const entryOf = (record, key) => attempt(describe, [record, key], NONE);
const has = (record, key) => entryOf(record, key) !== undefined;
function slot(record, key, any = false) {
  const entry = entryOf(record, key);
  if (entry === undefined || entry === NONE) return entry;
  return (any || entry.enumerable === true) && call(hasOwn, entry, 'value') ? entry.value : NONE;
}

function copy(value, path, seen, fail) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && value - value === 0) return value === 0 ? 0 : value;
  if (typeof value !== 'object') fail(path, 'expected acyclic JSON data');
  const list = call(isArray, value), proto = call(protoOf, value), done = apply(mapGet, seen, [value]);
  if ((list ? proto !== ArrProto : proto !== ObjProto && proto !== null) || done === seen)
    fail(path, 'expected acyclic JSON data');
  if (done !== undefined) return done;
  const keys = call(ownKeys, value), out = list ? [] : {};
  const length = list ? slot(value, 'length', true) : keys.length;
  let dense = !list || index(length) && length <= 0xffffffff && keys.length === length + 1;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], at = typeof key === 'string' ? call(Num, key) : fail(path, 'expected string keys');
    dense &&= !list || key === 'length' || index(at) && `${at}` === key;
  }
  if (!dense) fail(path, 'expected a dense list');
  if (!list) apply(sort, keys, []);
  apply(mapSet, seen, [value, seen]);
  for (let i = 0; i < length; i++) {
    const key = list ? `${i}` : keys[i], item = slot(value, key);
    if (item === NONE || item === undefined) fail(path, 'expected enumerable data properties');
    put(out, key, copy(item, `${path}.${key}`, seen, fail));
  }
  apply(mapSet, seen, [value, out]);
  return out;
}

function snapshot(value, path, block) {
  let issuePath = path, reason = 'Expected a JSON data record';
  try {
    if (!isRecord(value)) throw NONE;
    return copy(value, path, new SafeMap(), (at, message) => { issuePath = at; reason = message; throw NONE; });
  } catch {
    return block('proof-data', issuePath, reason);
  }
}

function seal(value) {
  if (value === null || typeof value !== 'object') return call(stringify, value);
  const list = call(isArray, value), keys = call(ownKeys, value);
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], item = slot(value, key, true), text = seal(item);
    if (key === 'length' && list || item === undefined || typeof key !== 'string') continue;
    out += (out ? ',' : '') + (list ? '' : `${call(stringify, key)}:`) + text;
  }
  call(freeze, value);
  return list ? `[${out}]` : `{${out}}`;
}

function stageMap(value, path, block) {
  const none = { __proto__: null };
  if (path === 'stage2' && value == null) return none;
  const keys = isRecord(value) ? attempt(ownKeys, [value], null) : null;
  if (!keys) {
    block('proof-surfaces', path, 'Expected a Tier-1 surface map');
    return none;
  }
  const email = has(value, 'email'), mail = has(value, 'mail');
  let other = false;
  for (let i = 0; i < keys.length; i++) other ||= typeof keys[i] !== 'string' || !(keys[i] in MAP_KEYS);
  if (other) block('proof-surface', path, 'Expected only Web, Email and TUI');
  if (email && mail) block('proof-surface', `${path}.email`, 'Supply one Email entry per stage');
  const alias = email && mail ? NONE : slot(value, email ? 'email' : 'mail');
  return { web: slot(value, 'web'), email: alias, tui: slot(value, 'tui') };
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
    const tag = slot(evidence, 'surface');
    if ((tag === 'mail' ? 'email' : tag) !== surface) {
      block('proof-surface', `${path}.surface`, 'Evidence must cover this surface');
      current = false;
    } else put(evidence, 'surface', surface);
  }
  return current;
}

function checkpoint(value, scope, surface, block) {
  const path = `stage1.${surface}`, verdict = snapshot(value, path, block);
  if (!verdict) return null;
  const current = fence(verdict, scope, surface, path, block), pass = slot(verdict, 'status') === 'pass';
  if (!pass) block('checkpoint-failed', `${path}.status`, 'The Safe Checkpoint needs a passing verdict');
  return current && pass ? verdict : null;
}

function overlay(value, scope, surface, block, warn) {
  if (value == null) return null;
  const path = `stage2.${surface}`;
  const status = isRecord(value) && slot(value, 'status');
  if (status === 'pending' || status === 'rejected') {
    return warn(`taste-${status}`, path, 'Use the Safe Checkpoint for this surface');
  }
  const review = status === 'approved' ? snapshot(value, path, block) : undefined;
  if (review === undefined || review && slot(review, 'status') !== 'approved') {
    return block('taste-status', `${path}.status`, 'Expected a pending, rejected or approved Taste review');
  }
  if (!review || !fence(review, scope, surface, path, block)) return null;
  const capture = slot(review, 'capture');
  if (!isRecord(capture) || !named(slot(capture, 'id'))) {
    return block('taste-capture', `${path}.capture`, 'An approval requires an identified capture');
  }
  const audit = slot(review, 'audit');
  const issues = isRecord(audit) && slot(audit, 'issues');
  if (issues === false || slot(audit, 'ok') !== true || slot(audit, 'captureId') !== slot(capture, 'id')
    || (issues !== undefined && (!call(isArray, issues) || issues.length !== 0))) {
    return block('taste-audit', `${path}.audit`, 'An approval requires a passing audit for its capture');
  }
  const current = fence(capture, scope, surface, `${path}.capture`, block, false);
  return fence(audit, scope, surface, `${path}.audit`, block, false) && current ? review : null;
}

function fieldValues(doc, scope, block) {
  if (!isRecord(doc)) return block('proof-data', 'doc', 'Expected a document record');
  if (has(doc, 'id') && slot(doc, 'id') !== scope.docId) block('proof-scope', 'doc.id', ID);
  if (has(doc, '_rev') && slot(doc, '_rev') !== scope.rev) block('proof-scope', 'doc._rev', REV);
  return snapshot(slot(doc, 'fields'), 'doc.fields', block);
}

/** A proof for { docId, rev, doc, schema, stage1, stage2 }; mail is an alias for email. @param {unknown} input */
export function assemblePublishProof(input) {
  const blockers = [], warnings = [], block = report(blockers), warn = report(warnings);
  const data = isRecord(input) ? input : {};
  const docId = slot(data, 'docId'), rawRev = slot(data, 'rev');
  const rev = revision(rawRev) ? rawRev : null;
  const scope = { docId, rev };
  if (!named(docId)) block('proof-scope', 'docId', ID);
  if (rev === null) block('proof-scope', 'rev', REV);
  const fields = fieldValues(slot(data, 'doc'), scope, block);
  const schema = snapshot(slot(data, 'schema'), 'schema', block);
  seal(schema);
  const found = schema ? validateFieldSchema(schema) : [];
  for (let i = 0; i < found.length; i++) {
    const { code, path, message } = found[i];
    block(code, path ? `schema.${path}` : 'schema', message);
  }
  const stage1 = stageMap(slot(data, 'stage1'), 'stage1', block);
  const stage2 = stageMap(slot(data, 'stage2'), 'stage2', block);
  const surfaces = {};
  let overlaid = false;
  for (let i = 0; i < SURFACES.length; i++) {
    const surface = SURFACES[i], entry = {
      checkpoint: checkpoint(stage1[surface], scope, surface, block),
      overlay: overlay(stage2[surface], scope, surface, block, warn),
    };
    overlaid ||= entry.overlay !== null;
    put(surfaces, surface, entry);
  }
  const eligible = blockers.length === 0, stage = eligible ? (overlaid ? 2 : 1) : null;
  const payload = { version: 1, docId, rev, stage, doc: { fields }, schema, surfaces };
  const canonicalPayload = eligible ? seal(payload) : null;
  const result = { eligible, stage, rev, surfaces, blockers, warnings, canonicalPayload };
  seal(result);
  return result;
}
