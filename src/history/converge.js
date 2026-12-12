import { validateSection } from '../model/place.js';
import { applyOp, OpRefused } from '../ops/place.js';

/** @typedef {{ clientId: string, seq: number, lamport: number, op: import('../ops/place.js').ArrangeOp }} StampedOp */
/** @typedef {import('../model/types.js').Section} Section */

/** @param {StampedOp} stamped */
function checkStamp(stamped) {
  if (!Number.isFinite(stamped?.lamport) || !Number.isFinite(stamped?.seq) ||
      typeof stamped.clientId !== 'string' || stamped.clientId.length === 0) {
    throw new TypeError('a stamp needs a client id and finite lamport and seq numbers');
  }
}

/** @param {StampedOp} a @param {StampedOp} b */
export function compareStamps(a, b) {
  checkStamp(a);
  checkStamp(b);
  return (a.lamport - b.lamport) || (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0) ||
    (a.seq - b.seq);
}

/** @param {StampedOp['op']} op */
export function opTargetKey(op) {
  switch (op.op) {
    case 'place': return `place:${op.frame}:${op.id}`;
    case 'pin-frame': return `pin:${op.frame}`;
    case 'relate': return `relate:${JSON.stringify(op.relation)}`;
    case 'unrelate': return `unrelate:${op.index}`;
  }
}

// For equal stamps, keep field order and distinguish values such as null, undefined and NaN.
function tieData(value) {
  if (typeof value === 'number') return ['number', Object.is(value, -0) ? '-0' : String(value)];
  if (value === undefined) return ['undefined'];
  if (value === null || typeof value !== 'object') return value;
  const fields = Object.entries(value).map(([name, field]) => [name, tieData(field)]);
  return Array.isArray(value) ? ['array', value.length, fields] : ['object', fields];
}

/** @param {Section} section @param {string} code @param {string} message */
function requireValid(section, code, message) {
  const faults = validateSection(section);
  if (faults.length) throw new OpRefused(code, message, faults);
}

/** Replay both traces in stamp order. Keep a restore for each displaced place or pin.
 * @param {Section} baseSection
 * @param {readonly StampedOp[]} traceA
 * @param {readonly StampedOp[]} traceB
 */
export function mergeTraces(baseSection, traceA, traceB) {
  try {
    requireValid(baseSection, 'invalid-base', 'base section is invalid');
  } catch (error) {
    // A malformed block list can make reading order throw before validation returns findings.
    if (error instanceof TypeError) throw new OpRefused('invalid-base', 'base section is invalid');
    throw error;
  }

  const entries = [...traceA, ...traceB];
  entries.forEach(checkStamp);
  const keys = new Map();
  const tieKey = (stamped) => {
    if (!keys.has(stamped)) keys.set(stamped, JSON.stringify(tieData(stamped)));
    return keys.get(stamped);
  };
  /** @param {StampedOp} a @param {StampedOp} b */
  const compareEntries = (a, b) => {
    const byStamp = compareStamps(a, b);
    if (byStamp) return byStamp;
    const left = tieKey(a), right = tieKey(b);
    return left < right ? -1 : left > right ? 1 : 0;
  };
  entries.sort(compareEntries);

  let section = baseSection;
  /** @type {StampedOp | undefined} */ let previous;
  /** @type {Map<string, StampedOp>} */ const winners = new Map();
  const applied = [], rejected = [], restores = [];
  for (const stamped of entries) {
    if (previous && compareEntries(previous, stamped) === 0) continue;
    previous = stamped;
    const { op } = stamped;
    try {
      const { section: candidate } = applyOp(section, op);
      requireValid(candidate, 'invalid', 'merged op would leave an invalid section');
      // Relation edits change a list. Only places and pins replace a value at the same target.
      if (op.op === 'place' || op.op === 'pin-frame') {
        const key = opTargetKey(op);
        const loser = winners.get(key);
        if (loser) {
          restores.push({ key, winner: stamped, loser, restoreOp: structuredClone(loser.op),
            reason: 'superseded-by-stamp' });
        }
        winners.set(key, stamped);
      }
      section = candidate;
      applied.push(stamped);
    } catch (error) {
      if (!(error instanceof OpRefused)) throw error;
      rejected.push({ stamped, code: error.code, message: error.message });
    }
  }

  requireValid(section, 'invalid-merge', 'merged section is invalid');
  return { section, applied, rejected, restores };
}
