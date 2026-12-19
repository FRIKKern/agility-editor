// The snapshot checks behind checkpoint-store.js, run on copies its reader made: every field is read as own data of
// the copy, never an inherited one, so a member planted on Object.prototype decides no answer. Built-ins are taken
// at load.
import { acceptsFieldValue, fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { validateEnvelope } from '../ops/portable-envelope.js';
import { builtInsIntact } from './checkpoint-store-guard.js';

/** @typedef {import('./checkpoint-store.js').Data} Data */
/** @typedef {import('./checkpoint-store.js').StageOne} StageOne */
/** @typedef {import('./checkpoint-store.js').StageTwo} StageTwo */
/** @typedef {import('./checkpoint-store.js').Snapshot} Snapshot */

const apply = Reflect.apply, keysOf = Object.keys, hasOwn = Object.hasOwn, isArray = Array.isArray;
const trim = String.prototype.trim, SavedTypeError = TypeError;

const VERSION = 1;
const SURFACES = /** @type {Record<string, true>} */ ({ __proto__: null, web: true, email: true, tui: true });
const ONE = ['stage', 'docId', 'doc', 'schema', 'values'], TWO = ['stage', 'base', 'overlays'];

/** @param {string} path @param {string} message @returns {never} */
export function refuse(path, message) {
  throw new SavedTypeError(`${path}: ${message}`);
}

/** The own data at `key`, never an inherited one. @param {unknown} value @param {string} key @returns {unknown} */
export const own = (value, key) => isDataRecord(value) && hasOwn(value, key) ? value[key] : undefined;

/** @param {unknown} value @param {string[]} keys @returns {value is Data} */
export function recordWith(value, keys) {
  if (!isDataRecord(value) || keysOf(value).length !== keys.length) return false;
  for (let i = 0; i < keys.length; i++) if (!hasOwn(value, keys[i])) return false;
  return true;
}

/** @param {unknown} value @returns {value is Data} */
const nonemptyRecord = (value) => isDataRecord(value) && keysOf(value).length > 0;

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;

/** @param {Data} data @param {string} path @returns {StageOne} */
function stageOne(data, path) {
  if (!recordWith(data, ONE) || !named(own(data, 'docId')))
    refuse(path, 'Stage 1 requires a document id, document, schema and values');
  // These checks call built-ins live in the modules they lean on, so a replaced one refuses rather than passes.
  if (!builtInsIntact()) refuse(path, 'a built-in the Stage 1 checks lean on was replaced');
  const doc = own(data, 'doc'), schema = own(data, 'schema'), values = own(data, 'values');
  const issues = validateEnvelope({ version: VERSION, doc, schema, values, surfaces: { web: {} } });
  if (issues.length > 0) refuse(`${path}.${own(issues[0], 'path')}`, `${own(issues[0], 'message')}`);
  const fields = own(schema, 'fields');
  for (let i = 0; isArray(fields) && i < fields.length; i++) {
    const name = own(fields[i], 'name'), parts = fieldPath(name), at = `${path}.values.${name}`;
    if (parts === undefined) refuse(at, 'the stored field value has the wrong type');
    let value = values;
    for (let j = 0; j < parts.length; j++) value = own(value, parts[j]);
    const type = /** @type {Parameters<typeof acceptsFieldValue>[0]} */ (own(fields[i], 'type'));
    if (value != null && !acceptsFieldValue(type, value))
      refuse(at, 'the stored field value has the wrong type');
  }
  return /** @type {StageOne} */ (/** @type {unknown} */ (data));
}

/** @param {unknown} overlay */
function approvedOverlay(overlay) {
  const translation = own(overlay, 'translation'), violations = own(translation, 'violations');
  return isDataRecord(overlay) && nonemptyRecord(own(overlay, 'candidate'))
    && own(overlay, 'decision') === 'use-stage-2' && isDataRecord(translation) && own(translation, 'ok') === true
    && isArray(violations) && violations.length === 0
    && own(own(overlay, 'comparison'), 'decision') === 'use-stage-2';
}

/** @param {Data} data @param {string} path @returns {StageTwo} */
function stageTwo(data, path) {
  const overlays = own(data, 'overlays');
  if (!recordWith(data, TWO) || !named(own(data, 'base')) || !nonemptyRecord(overlays))
    refuse(path, 'Stage 2 requires a base checkpoint id and at least one approved overlay');
  const surfaces = keysOf(overlays);
  for (let i = 0; i < surfaces.length; i++) {
    const at = `${path}.overlays.${surfaces[i]}`;
    if (!hasOwn(SURFACES, surfaces[i])) refuse(at, 'expected a Tier-1 surface');
    if (!approvedOverlay(overlays[surfaces[i]]))
      refuse(at, 'expected an approved Taste iteration with passing translation and comparison');
  }
  return /** @type {StageTwo} */ (/** @type {unknown} */ (data));
}

/** @param {unknown} data @param {string} path @returns {Snapshot} */
export function checkSnapshot(data, path) {
  if (isDataRecord(data)) {
    if (own(data, 'stage') === 1) return stageOne(data, path);
    if (own(data, 'stage') === 2) return stageTwo(data, path);
  }
  return refuse(path, 'expected a Stage 1 or Stage 2 snapshot');
}
