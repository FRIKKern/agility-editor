import { isBlockBindingOp } from '../ops/block-binding.js';
import { acceptBatch, createOutbox } from './commit.js';

/** Refuses host-local binding ops before a batch can reach a seam 2 acceptor. @type {typeof acceptBatch} */
export const acceptHostBatch = (accept, ops, rev, opts, onAccepted, onRejected) => {
  if (accept || opts.requireAccept) {
    const local = ops.find((op) => isBlockBindingOp(op) || op.op === 'restore-removed-block');
    if (local) {
      onRejected(Object.assign(new Error(`${local.op} is host-local; a host that accepts ops cannot send it`),
        { code: 'unsupported-op' }));
      return { pending: false, ok: false };
    }
  }
  return acceptBatch(accept, ops, rev, opts, onAccepted, onRejected);
};

/** @typedef {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   getFields?: () => import('../model/bound-display.js').FieldTitles,
 *   onPreview?: (section: import('../model/types.js').Section, frame: string, ids: string[]) => void,
 *   hasFocus?: () => boolean, canFocus?: () => boolean, onRender: () => void, onSyncChrome: () => void,
 *   onSyncSelection: () => void, onFocusSelected: (reveal?: boolean) => void, onSay?: (text: string) => void,
 *   onEmit: (name: string, detail: object) => void }} ControllerHost */

/** @param {{ epoch: () => number, rev: () => string, accept: () => Parameters<typeof acceptBatch>[0],
 *   requiresAccept?: () => boolean, sync: () => void, emit: Parameters<typeof createOutbox>[0] }} host */
export function createSubmission(host) {
  /** @type {{ abort?: () => void }} */ let pending = null;
  const settle = createOutbox(host.emit, host.epoch);
  return {
    busy: () => pending !== null,
    settle,
    clear(abort = false) {
      const req = pending;
      pending = null;
      if (abort) req?.abort?.();
    },
    /** @param {any[]} ops @param {(post: import('./commit.js').PostEvent, rev: string) => void} onAccepted
     * @param {(post: import('./commit.js').PostEvent, err: unknown) => void} onRejected */
    submit(ops, onAccepted, onRejected, abort = null) {
      const at = host.epoch(), req = { abort };
      pending = req;
      const live = () => at === host.epoch() && pending === req;
      const run = (/** @type {typeof onAccepted | typeof onRejected} */ body) => (/** @type {any} */ arg) => {
        if (!live()) return;
        pending = null;
        settle(at, (post) => body(post, arg));
      };
      const opts = { requireAccept: host.requiresAccept?.() };
      const st = acceptHostBatch(host.accept(), ops, host.rev(), opts, run(onAccepted), run(onRejected));
      if (!st.pending && pending === req) pending = null;
      else if (live()) host.sync();
      return st.ok;
    },
  };
}
