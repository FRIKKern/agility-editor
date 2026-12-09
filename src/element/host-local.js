import { isBlockBindingOp } from '../ops/block-binding.js';
import { acceptBatch } from './commit.js';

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
