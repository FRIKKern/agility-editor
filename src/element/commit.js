// Seam 4 acceptance and revision helpers for <bp-agility>: every bp-agility:ops batch carries seam 2 ops
// fenced with ifRev and emits { ops, rev } only after acceptance (local rev bump or host accept hook).

import { applyOp, OpRefused } from '../ops/place.js';

/** Advances a local revision string deterministically when no external acceptor is attached. */
export function nextRev(/** @type {string} */ rev) {
  if (/^\d+$/.test(rev)) return String(Number(rev) + 1);
  return rev ? `${rev}.1` : '1';
}

/** Stamps section and ifRev onto each op in a batch without mutating the inputs. */
export function tagOps(/** @type {any[]} */ ops, /** @type {string} */ sectionId, /** @type {string} */ ifRev) {
  return ops.map((op) => ({ ...op, section: op.section ?? sectionId, ifRev }));
}

/** Extracts an accepted revision string from an acceptor result, or throws when invalid. */
export function readAcceptedRev(/** @type {any} */ result) {
  if (typeof result === 'string' && result) return result;
  if (result && typeof result.rev === 'string' && result.rev) return result.rev;
  throw new Error('acceptor must resolve with a non-empty { rev } string');
}

/** Normalizes any error into a Seam 4 bp-agility:error detail payload. */
export function errorDetail(/** @type {unknown} */ err, /** @type {string} */ fallbackCode) {
  if (err instanceof OpRefused) return { code: err.code, message: err.message };
  const e = /** @type {any} */ (err);
  return {
    code: typeof e?.code === 'string' ? e.code : fallbackCode,
    message: err instanceof Error ? err.message : String(err),
  };
}

/** Validates a batch of arrangement ops against `base` without touching history. */
export function dryRunOps(/** @type {any} */ base, /** @type {any[]} */ ops) {
  let next = base;
  for (const op of ops) next = applyOp(next, op).section;
  return next;
}

/** Collapses a lifted keyboard move's intermediate ops into one net place op. */
export function collapseLiftOps(/** @type {any[]} */ ops) {
  if (!ops.length) return [];
  const first = ops[0], last = ops[ops.length - 1];
  return [first.derived ? { ...last, derived: first.derived } : last];
}

/**
 * Runs acceptance for `ops` fenced on `ifRev`: immediately in local mode when `accept` is null, or after
 * `accept(ops, ifRev)` settles (sync or async). Never invokes `onAccepted` on refusal/rejection.
 * @param {((ops: any[], ifRev: string) => any) | null} accept
 * @param {any[]} ops @param {string} ifRev
 * @param {(rev: string) => void} onAccepted @param {(err: unknown) => void} onRejected
 * @returns {{ pending: boolean, ok: boolean }}
 */
export function acceptBatch(accept, ops, ifRev, onAccepted, onRejected) {
  if (!accept) { onAccepted(nextRev(ifRev)); return { pending: false, ok: true }; }
  let res;
  try { res = accept(ops, ifRev); } catch (err) { onRejected(err); return { pending: false, ok: false }; }
  if (res && typeof res.then === 'function') {
    res.then(
      (val) => {
        let rev;
        try { rev = readAcceptedRev(val); } catch (err) { onRejected(err); return; }
        onAccepted(rev);
      },
      (err) => onRejected(err),
    );
    return { pending: true, ok: true };
  }
  let rev;
  try { rev = readAcceptedRev(res); } catch (err) { onRejected(err); return { pending: false, ok: false }; }
  onAccepted(rev);
  return { pending: false, ok: true };
}
