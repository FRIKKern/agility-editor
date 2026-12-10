// Seam 4 acceptance and revision helpers for <bp-agility>: every bp-agility:ops batch carries deep-cloned seam 2
// ops fenced with ifRev and emits { ops, rev } only after acceptance (never fabricating a server rev when bound
// to a doc-id or dataset without an acceptor).

import { applyOp, OpRefused } from '../ops/place.js';
import { closeEmptyRows } from '../ops/remove-block.js';

/** Advances a local revision string in standalone (unbound) mode when no external acceptor is attached. */
export function nextRev(/** @type {string} */ rev) {
  if (/^\d+$/.test(rev)) return String(Number(rev) + 1);
  return rev ? `${rev}.1` : '1';
}

/** Deep-clones each op and fills in missing section and revision fences. */
export function tagOps(/** @type {any[]} */ ops, /** @type {string} */ sectionId, /** @type {string} */ ifRev) {
  return ops.map((op) => {
    const copy = structuredClone(op);
    return { ...copy, section: copy.section ?? sectionId, ifRev: copy.ifRev ?? ifRev };
  });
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
    message: typeof e?.message === 'string' ? e.message : String(err),
  };
}

/**
 * Plans the final places for a move or resize in one frame. Close rows after every member lands so the
 * preview can use the original grid. The resulting place ops share one revision and one undo step.
 * @param {import('../model/types.js').Section} base @param {import('../ops/place.js').PlaceOp[]} ops
 */
export function closeGestureRows(base, ops) {
  const { frame } = ops[0];
  const next = ops.reduce((section, op) => applyOp(section, op).section, base);
  const { places } = next.layout.frames[frame];
  const moved = closeEmptyRows(places);
  const planned = ops.map((op) => {
    if (!Object.hasOwn(moved, op.id)) return op;
    delete moved[op.id];
    return { ...op, area: places[op.id].area };
  });
  for (const id of Object.keys(moved)) planned.push({ op: 'place', frame, id, area: places[id].area });
  return planned;
}

/** Collapses a lifted keyboard move's intermediate ops into one net place op. */
export function collapseLiftOps(/** @type {any[]} */ ops) {
  if (!ops.length) return [];
  const first = ops[0], last = ops[ops.length - 1];
  return [structuredClone(first.derived ? { ...last, derived: first.derived } : last)];
}

/** @typedef {(name: string, detail: object, guard?: () => boolean) => void} PostEvent */

/**
 * Creates a settlement outbox. `settle(epoch, body)` reserves a slot when a settlement starts; `body` updates state
 * and renders, then posts its events into the slot. Slots reach `emit` in reservation order once the outermost
 * settlement ends, so a request settling inside another one's render or focus never emits its { ops, rev } ahead
 * of the outer batch. An event is dropped once its epoch moves on or its dispatch-time guard returns false.
 * @param {(name: string, detail: object) => void} emit @param {() => number} currentEpoch
 * @returns {(epoch: number, body: (post: PostEvent) => void) => void}
 */
export function createOutbox(emit, currentEpoch) {
  /** @type {{ epoch: number, events: [string, object, (() => boolean) | undefined][] }[]} */ const slots = [];
  let depth = 0, flushing = false;
  const flush = () => {
    if (flushing) return;
    flushing = true;
    try {
      for (let slot = slots.shift(); slot; slot = slots.shift()) {
        for (const [name, detail, guard] of slot.events) {
          if (slot.epoch !== currentEpoch()) break;
          if (guard && !guard()) continue;
          emit(name, detail);
        }
      }
    } finally { flushing = false; }
  };
  return (epoch, body) => {
    /** @type {{ epoch: number, events: [string, object, (() => boolean) | undefined][] }} */
    const slot = { epoch, events: [] };
    slots.push(slot);
    depth += 1;
    try { body((name, detail, guard) => { slot.events.push([name, detail, guard]); }); } finally {
      depth -= 1;
      if (depth === 0) flush();
    }
  };
}

/**
 * Runs acceptance for `ops` fenced on `ifRev`. When `requireAccept` is true (element bound to a doc-id or dataset)
 * and no acceptor is attached, refuses without fabricating a revision or emitting bp-agility:ops.
 * @param {((ops: any[], ifRev: string) => any) | null} accept
 * @param {any[]} ops @param {string} ifRev @param {{ requireAccept?: boolean }} opts
 * @param {(rev: string) => void} onAccepted @param {(err: unknown) => void} onRejected
 * @returns {{ pending: boolean, ok: boolean }}
 */
export function acceptBatch(accept, ops, ifRev, { requireAccept = false }, onAccepted, onRejected) {
  if (ops.some((op) => op.ifRev !== undefined && op.ifRev !== ifRev)) {
    onRejected(new OpRefused('stale-rev', 'The batch was planned for a different revision'));
    return { pending: false, ok: false };
  }
  if (!accept) {
    if (requireAccept) {
      const err = Object.assign(new Error('Server acceptance handler required for doc-id/dataset edits'),
        { code: 'no-acceptor' });
      onRejected(err);
      return { pending: false, ok: false };
    }
    onAccepted(nextRev(ifRev));
    return { pending: false, ok: true };
  }
  let res;
  try {
    res = accept(structuredClone(ops), ifRev);
  } catch (err) {
    onRejected(err);
    return { pending: false, ok: false };
  }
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

/** @typedef {{ after: string[], focus: boolean, report: (error?: ReturnType<typeof errorDetail>) => void }} Deletion */
