// Ops that arrive from outside the editor's history: a host's batch (src/element/core-ops.js), a session user op
// (src/core/session.js) and a gesture plan (src/element/editor-history.js). Each entry copies the op with
// structuredClone, which runs accessors and copies whatever the op holds, so the op is checked first, reading own data
// properties only: its verb is a string, restore-site-styles is refused (only Undo makes it), and set-site-styles
// carries a declaration that passes, as plain JSON data within the list caps. A declaration that would be refused is
// refused here, before anything runs an accessor or copies an oversized list.
//
// Every built-in a check uses is taken at module load, so a page that replaces Object.getOwnPropertyDescriptor,
// Object.hasOwn, Array.isArray, a Map member or Array.prototype.map changes no answer. Each (object, key) is described
// at most once per call, a number keyed as its string, so a list's length is read once, a proxy's get trap never runs,
// and an op listed twice is read and audited once. An accessor, or a trap that throws, is refused as OpRefused.
import { auditSiteStyles } from '../model/site-styles.js';
import { OpRefused } from './place.js';

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const MAX_LENGTH = 2 ** 32 - 1;

/** @typedef {{ ok: boolean, has: boolean, value: unknown }} Slot */
/** @typedef {(object: object, key: string | number) => Slot} Reader */

/** A reader of own data that describes each (object, key) at most once; `ok` is false for an accessor or a trap's
 * throw, and an absent key reads as undefined, never as a prototype's. @returns {Reader} */
function ownReader() {
  const objects = new SavedMap();
  return (object, key) => {
    const k = typeof key === 'number' ? '' + key : key;
    let fields = apply(mapGet, objects, [object]);
    if (fields === undefined) apply(mapSet, objects, [object, (fields = new SavedMap())]);
    let slot = apply(mapGet, fields, [k]);
    if (slot === undefined) {
      let field, ok = true;
      try {
        field = describe(object, k);
      } catch {
        ok = false;
      }
      ok = ok && (field === undefined || hasOwn(field, 'value'));
      slot = { __proto__: null, ok, has: field !== undefined, value: ok && field ? field.value : undefined };
      apply(mapSet, fields, [k, slot]);
    }
    return slot;
  };
}

/** An own data property of `value`, or a refusal when it is an accessor or cannot be read.
 * @param {Reader} own @param {unknown} value @param {string | number} key @param {string} message */
function data(own, value, key, message) {
  if (value === null || typeof value !== 'object') return undefined;
  const slot = own(value, key);
  if (!slot.ok) throw new OpRefused('op', message);
  return slot.value;
}

/** @param {Reader} own @param {unknown} op */
function check(own, op) {
  const verb = data(own, op, 'op', 'an op names its verb as data');
  if (typeof verb !== 'string') throw new OpRefused('op', 'an op names its verb as a string');
  if (verb === 'restore-site-styles')
    throw new OpRefused('unsupported-op', 'Putting back site styles is only available through Undo.');
  if (verb !== 'set-site-styles') return;
  const slot = own(/** @type {object} */ (op), 'siteStyles');
  if (!slot.ok || !slot.has) throw new OpRefused('site-styles', `${verb} takes siteStyles as data`);
  if (slot.value === null) return;
  const { findings } = auditSiteStyles(slot.value);
  const count = findings.length;
  if (!count) return;
  /** @type {import('../model/types.js').Finding[]} */ const faults = [];
  for (let index = 0; index < count; index++) {
    const finding = findings[index];
    const fault = { ...finding, path: `siteStyles.${finding.path}` };
    const slot = { __proto__: null, value: fault, writable: true, enumerable: true, configurable: true };
    define(faults, index, slot);
  }
  throw new OpRefused('site-styles', faults[0].message, faults);
}

/** Throws OpRefused for an op that cannot be taken from outside; never runs an accessor. @param {unknown} op */
export function checkIncomingOp(op) {
  check(ownReader(), op);
}

/** checkIncomingOp for one op or each op of a list, read by own data properties: the list's length once, each index
 * once, a hole as no op, and an op listed twice checked once. @param {unknown} input */
export function checkIncomingOps(input) {
  const own = ownReader();
  let list;
  try {
    list = isArray(input);
  } catch {
    throw new OpRefused('op', 'a list of ops holds data');
  }
  if (!list) return check(own, input);
  const length = data(own, input, 'length', 'a list of ops holds data');
  if (typeof length !== 'number' || !isSafeInteger(length) || length < 0 || length > MAX_LENGTH)
    throw new OpRefused('op', 'a list of ops holds data');
  const checked = new SavedMap();
  for (let index = 0; index < length; index++) {
    const op = data(own, input, index, 'a list of ops holds data');
    if (op !== null && typeof op === 'object' && apply(mapHas, checked, [op])) continue;
    check(own, op);
    if (op !== null && typeof op === 'object') apply(mapSet, checked, [op, true]);
  }
}
