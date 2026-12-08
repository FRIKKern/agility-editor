const REQUIRED_WIDTHS = 5;
const DRIFT_LIMIT_PX = 1;
const ACCESSOR = Symbol('accessor');
const NO_FAILURES = Object.freeze([]);

/** @typedef {'Checking' | 'Unchecked' | 'Clean' | 'Blocked'} Badge */
/** @typedef {Readonly<{
 *   badge: Badge, line: string, parityLine: string, canPublish: boolean,
 *   failedLaws: readonly string[], failedFeelLaws: readonly string[],
 *   maxDriftPx: number, measuredWidths: number
 * }>} Report */

/** @param {unknown} value @returns {value is object} */
function record(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {unknown} value @param {PropertyKey} key @returns {unknown} */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const property = Object.getOwnPropertyDescriptor(value, key);
  if (!property) return undefined;
  return Object.hasOwn(property, 'value') ? property.value : ACCESSOR;
}

/** @param {unknown} value @returns {unknown[] | null} */
function rows(value) {
  if (!Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Array.prototype && prototype !== null) return null;
  const length = own(value, 'length');
  // A high length can come from holes. Check the tail before reading any rows.
  if (typeof length !== 'number' || (length > 0 && !Object.hasOwn(value, length - 1))) return null;
  const list = [];
  for (let index = 0; index < length; index++) {
    const row = own(value, index);
    if (row === undefined && !Object.hasOwn(value, index)) return null;
    list.push(row);
  }
  return list;
}

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.trim().length > 0;

/** @param {unknown} value @returns {value is string | number} */
const revision = (value) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));

/** @param {unknown} value @param {boolean} allowAcceptance */
function lawFailures(value, allowAcceptance) {
  /** @type {string[]} */
  const failed = [];
  if (!allowAcceptance && value === undefined) return { failed, valid: true };
  const list = rows(value);
  let valid = list !== null && (!allowAcceptance || list.length > 0);
  for (const row of list ?? []) {
    const id = record(row) ? own(row, 'id') : undefined;
    if (!named(id)) {
      valid = false;
      continue;
    }
    const status = own(row, 'status');
    const accepted = allowAcceptance && status === 'accepted' && named(own(row, 'accepted_by'));
    if (status !== 'pass' && !accepted) failed.push(id);
  }
  return { failed, valid };
}

/** @param {unknown} flag */
const completeFlag = (flag) => flag === undefined || flag === true;

/** @param {object} bundle */
function summarizeParity(bundle) {
  const diffs = own(bundle, 'diffs');
  const list = rows(diffs);
  const widths = new Set();
  let complete = list !== null && completeFlag(own(bundle, 'complete')) && completeFlag(own(diffs, 'complete'));
  let maxDriftPx = 0;
  let worstWidth = 0;
  for (const row of list ?? []) {
    const diff = record(row) ? row : {};
    const width = own(diff, 'width');
    const maxPx = own(diff, 'changed_px');
    if (typeof width !== 'number' || !Number.isSafeInteger(width) || width <= 0
      || typeof maxPx !== 'number' || !Number.isFinite(maxPx) || maxPx < 0 || !named(own(diff, 'frame'))) {
      complete = false;
      continue;
    }
    widths.add(width);
    if (maxPx > maxDriftPx) {
      maxDriftPx = maxPx;
      worstWidth = width;
    }
  }
  const measuredWidths = widths.size;
  complete = complete && measuredWidths >= REQUIRED_WIDTHS;
  const parityFailed = maxDriftPx > DRIFT_LIMIT_PX;
  let parityLine;
  if (!complete) parityLine = `1px parity incomplete: measured ${measuredWidths} of 5 widths.`;
  else if (parityFailed) parityLine = `1px parity failed: ${maxDriftPx}px drift at ${worstWidth}px (limit 1px).`;
  else if (maxDriftPx === 0) parityLine = '1px parity holds across all 5 widths.';
  else parityLine = `1px parity holds across all 5 widths (max drift ${maxDriftPx}px).`;
  return { complete, parityFailed, parityLine, maxDriftPx, measuredWidths };
}

/** @param {number} totalFaults @param {boolean} parityFailed */
function blockedLine(totalFaults, parityFailed) {
  if (totalFaults === 0 && parityFailed) return 'Blocked: canvas and live page drifted past 1px.';
  if (totalFaults <= 1) return 'Blocked: 1 fault found. Fix it and check again.';
  return `Blocked: ${totalFaults} faults found. Fix them and check again.`;
}

/** @param {Badge} badge @param {string} line @returns {Report} */
function unchecked(badge, line) {
  return Object.freeze({
    badge, line, parityLine: '', canPublish: false, failedLaws: NO_FAILURES, failedFeelLaws: NO_FAILURES,
    maxDriftPx: 0, measuredWidths: 0,
  });
}

/**
 * Summarize a Seam 3 proof bundle and optional verdicts from verifyFeelLaws.
 * @param {unknown} input An object with bundle, rev, feelVerdicts and running fields.
 * @returns {Report}
 */
export function formatM1ProofReport(input) {
  const request = record(input) ? input : {};
  const running = own(request, 'running');
  if (running === true) return unchecked('Checking', 'Checking the page at 5 widths…');
  const bundle = own(request, 'bundle');
  if (!bundle) {
    return unchecked('Unchecked', 'Not checked yet. Run Check page; publish stays locked until the proof is clean.');
  }
  const proof = record(bundle) ? bundle : {};
  const rev = own(request, 'rev');
  const bundleRev = own(proof, 'rev');
  if (rev != null && (!revision(rev) || !revision(bundleRev) || String(bundleRev) !== String(rev))) {
    return unchecked('Unchecked', 'Draft changed since the last check. Run Check page again.');
  }
  const laws = lawFailures(own(proof, 'laws'), true);
  const feel = lawFailures(own(request, 'feelVerdicts'), false);
  const { complete, parityFailed, parityLine, maxDriftPx, measuredWidths } = summarizeParity(proof);
  const totalFaults = laws.failed.length + feel.failed.length;
  const canPublish = running !== ACCESSOR && own(proof, 'status') === 'pass' && laws.valid && feel.valid
    && complete && !parityFailed && totalFaults === 0;
  return Object.freeze({
    badge: canPublish ? 'Clean' : 'Blocked',
    line: canPublish
      ? 'Clean at all 5 widths. The page holds; Publish request is unlocked.'
      : blockedLine(totalFaults, parityFailed),
    parityLine,
    canPublish,
    failedLaws: Object.freeze(laws.failed),
    failedFeelLaws: Object.freeze(feel.failed),
    maxDriftPx,
    measuredWidths,
  });
}
