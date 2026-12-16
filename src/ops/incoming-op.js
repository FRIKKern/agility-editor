// Ops that arrive from outside the editor's history: a host's batch (src/element/core-ops.js), a session user op
// (src/core/session.js) and a gesture plan (src/element/editor-history.js). Each entry copies the op with
// structuredClone, which runs accessors and copies whatever the op holds, so the op is checked first, reading own data
// properties only: its verb is a string, restore-site-styles is refused (only Undo makes it), and set-site-styles
// carries a declaration that passes, as plain JSON data within the list caps. A declaration that would be refused is
// refused here, before anything runs an accessor or copies an oversized list.
import { auditSiteStyles } from '../model/site-styles.js';
import { OpRefused } from './place.js';

/** An own data property of `value`, or a refusal when it is an accessor.
 * @param {unknown} value @param {PropertyKey} key @param {string} message */
function data(value, key, message) {
  if (value === null || typeof value !== 'object') return undefined;
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (slot && !Object.hasOwn(slot, 'value')) throw new OpRefused('op', message);
  return slot?.value;
}

/** Throws OpRefused for an op that cannot be taken from outside; never runs an accessor. @param {unknown} op */
export function checkIncomingOp(op) {
  const verb = data(op, 'op', 'an op names its verb as data');
  if (typeof verb !== 'string') throw new OpRefused('op', 'an op names its verb as a string');
  if (verb === 'restore-site-styles')
    throw new OpRefused('unsupported-op', 'Putting back site styles is only available through Undo.');
  if (verb !== 'set-site-styles') return;
  const slot = Object.getOwnPropertyDescriptor(op, 'siteStyles');
  if (!slot || !Object.hasOwn(slot, 'value')) throw new OpRefused('site-styles', `${verb} takes siteStyles as data`);
  if (slot.value === null) return;
  const { findings } = auditSiteStyles(slot.value);
  if (!findings.length) return;
  const faults = findings.map((f) => ({ ...f, path: `siteStyles.${f.path}` }));
  throw new OpRefused('site-styles', faults[0].message, faults);
}

/** checkIncomingOp for one op or each op of a list, read by own data properties. @param {unknown} input */
export function checkIncomingOps(input) {
  if (!Array.isArray(input)) return checkIncomingOp(input);
  for (let index = 0; index < input.length; index++) checkIncomingOp(data(input, index, 'a list of ops holds data'));
}
