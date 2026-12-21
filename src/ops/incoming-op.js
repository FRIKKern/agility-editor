// Ops that arrive from outside the editor's history: a host's batch (src/element/core-ops.js), a session user op
// (src/core/session.js) and a gesture plan (src/element/editor-history.js). Each entry copies the op with
// structuredClone, which runs accessors and copies whatever the op holds, so the op is checked first, reading own data
// properties only: its verb is a string, restore-site-styles is refused (only Undo makes it), and set-site-styles
// carries a declaration that passes, as plain JSON data within the list caps. A declaration that would be refused is
// refused here, before anything runs an accessor or copies an oversized list.
//
// Every op, list and siteStyles slot is read through one reader per call (incoming-op-read.js): one WeakMap, every
// own key described once, a failed read remembered, every visit charged to the call's own budget, and a function never
// read. A proxy's get trap never runs, and an op listed twice is read and audited once. An accessor among an op's own
// keys, or a trap that throws, is refused as OpRefused; a call past the budget is refused as `op` too.
import { auditSiteStyles } from '../model/site-styles.js';
import { OpRefused } from './place.js';
import { opReader, put } from './incoming-op-read.js';

const SavedOpRefused = OpRefused, audit = auditSiteStyles;
const AS_DATA = 'an op names its verb as data', AS_STRING = 'an op names its verb as a string';
const LIST = 'a list of ops holds data', FIELDS = 'an op holds its fields as data';
const TOO_BIG = 'a list of ops is too big to read';

/** @typedef {ReturnType<typeof opReader>} Reader */

/** @param {string} code @param {string} message @param {import('../model/types.js').Finding[]} [findings] */
const refuse = (code, message, findings) => (findings === undefined
  ? new SavedOpRefused(code, message) : new SavedOpRefused(code, message, findings));

/** @param {Reader} reader @param {import('./incoming-op-read.js').Entry} entry @param {unknown} op
 * @param {number} depth */
function check(reader, entry, op, depth) {
  if (entry.failed) throw refuse('op', AS_DATA);
  const named = reader.slot(entry, 'op');
  if (named !== undefined && !named.ok) throw refuse('op', AS_DATA);
  const verb = named === undefined ? undefined : named.value;
  if (typeof verb !== 'string') throw refuse('op', AS_STRING);
  if (verb === 'restore-site-styles')
    throw refuse('unsupported-op', 'Putting back site styles is only available through Undo.');
  const styles = verb === 'set-site-styles' ? reader.slot(entry, 'siteStyles') : undefined;
  if (entry.bad - (styles !== undefined && !styles.ok ? 1 : 0) > 0) throw refuse('op', FIELDS);
  if (verb !== 'set-site-styles') return;
  if (styles === undefined || !styles.ok || !styles.has)
    throw refuse('site-styles', `${verb} takes siteStyles as data`);
  const value = reader.visit(styles.value, depth + 1);
  if (value === null) return;
  const findings = audit(value).findings, count = findings.length;
  if (!count) return;
  /** @type {import('../model/types.js').Finding[]} */ const faults = [];
  for (let index = 0; index < count; index++) {
    const finding = findings[index];
    put(faults, index, { ...finding, path: `siteStyles.${finding.path}` });
  }
  throw refuse('site-styles', faults[0].message, faults);
}

/** One op at `depth`: a primitive or a function names no verb, and no trap of a function runs.
 * @param {Reader} reader @param {unknown} op @param {number} depth */
function checkOne(reader, op, depth) {
  const entry = reader.entry(op, depth);
  if (entry === null) throw refuse('op', AS_STRING);
  if (entry.checked) {
    // An op checked before is not audited again, but its siteStyles slot is one visit each time, as at first.
    const named = reader.slot(entry, 'op'), styles = reader.slot(entry, 'siteStyles');
    if (named !== undefined && named.value === 'set-site-styles' && styles !== undefined)
      reader.visit(styles.value, depth + 1);
    return;
  }
  check(reader, entry, op, depth);
  entry.checked = true;
}

/** Runs `run` with a fresh reader; the reader's own stop becomes the refusal of a call too big to read.
 * @param {(reader: Reader) => void} run */
function guarded(run) {
  const reader = opReader();
  try {
    run(reader);
  } catch (error) {
    if (error === reader.stop) throw refuse('op', TOO_BIG);
    throw error;
  }
}

/** Throws OpRefused for an op that cannot be taken from outside; never runs an accessor. @param {unknown} op */
export function checkIncomingOp(op) {
  guarded((reader) => {
    const entry = reader.entry(op, 0);
    if (entry === null) throw refuse('op', AS_STRING);
    check(reader, entry, op, 0);
  });
}

/** checkIncomingOp for one op or each op of a list, read by own data properties: the list's length once, each index
 * once, a hole as no op, and an op listed twice checked once. @param {unknown} input */
export function checkIncomingOps(input) {
  guarded((reader) => {
    const list = reader.entry(input, 0);
    if (list === null) throw refuse('op', AS_STRING);
    if (!list.list) return check(reader, list, input, 0);
    if (list.failed) throw refuse('op', LIST);
    if (list.length < 0 || list.stray) throw refuse('op', LIST);
    for (let index = 0; index < list.length; index++) {
      const item = reader.slot(list, '' + index);
      if (item !== undefined && !item.ok) throw refuse('op', LIST);
      checkOne(reader, item === undefined ? undefined : item.value, 1);
    }
  });
}
