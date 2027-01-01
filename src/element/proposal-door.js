// The agent proposal door of <bp-agility>: reviewProposal announces only a proposal that keeps the page valid, and
// fenceReviews keeps the element's apply from accepting a review made on another load of the canvas.

import { frozenCopy, gateProposal } from '../core/agent-proposal.js';
import { OpRefused } from '../ops/place.js';
import { errorDetail } from './commit.js';
import { applyEditorOp } from './proof.js';

/** @typedef {import('../model/types.js').Section} Section */

/** Each reviewed op, and each list of them, with the canvas, the load and the document it was reviewed on.
 * @type {WeakMap<object, { el: object, epoch: number | undefined, docId: string }>} */
const reviewed = new WeakMap();
/** @type {WeakMap<object, { readonly epoch: number }>} */
const loads = new WeakMap();
/** The controller of `el` (receive-door.js). @param {object} el */
export const ctrlOf = (el) => /** @type {ReturnType<typeof import('./controller.js').createController>} */ (
  loads.get(el));

/**
 * Fence the element's apply door on the load each review was made on. setSection, a new doc-id, dataset or contract,
 * and a remote edit each start a new epoch; a revision can repeat across them (a section loaded again without a
 * _rev starts at '0' again), so the reviewed ifRev alone cannot tell a review from an earlier load. Accepting a
 * reviewed op on another canvas (two canvases can share a document, a section and epoch 0), from an earlier epoch,
 * or for a document no longer open, is refused as stale and applies nothing.
 * @template {{ readonly epoch: number, apply: (ops: any, ...rest: any[]) => boolean }} C
 * @param {import('./bp-agility.js').BpAgility} el @param {C} ctrl @returns {C}
 */
export function fenceReviews(el, ctrl) {
  loads.set(el, ctrl);
  const apply = ctrl.apply;
  ctrl.apply = function (ops, ...rest) {
    if (!reviewedElsewhere(el, ctrl.epoch, ops)) return apply.call(this, ops, ...rest);
    const stale = new OpRefused('stale-rev', 'The proposal was reviewed on a section that is no longer open');
    el.emit('error', errorDetail(stale, 'stale-rev', el.contract === '0.2'));
    return false;
  };
  return ctrl;
}

/** @param {import('./bp-agility.js').BpAgility} el @param {number} epoch @param {unknown} ops */
function reviewedElsewhere(el, epoch, ops) {
  try {
    const list = Array.isArray(ops) ? [ops, ...ops] : [ops];
    return list.some((op) => {
      const at = op !== null && typeof op === 'object' ? reviewed.get(op) : undefined;
      return at !== undefined && (at.el !== el || at.epoch !== epoch || at.docId !== el.docId);
    });
  } catch { return false; } // Not a list apply can read: apply refuses it with its own reason.
}

/**
 * The one way an agent's proposal reaches the person at this canvas: it must name this canvas's document, it is
 * replayed with the verbs Accept will run (applyEditorOp) and held to seam 1 (core/agent-proposal.js). Only a
 * proposal that passes is announced, as `bp-agility:proposal` with a frozen copy of the reviewed ops and the section
 * they make. The person accepts with apply(ops, label); the ops are fenced on the reviewed section and revision, so
 * an edit made in between is refused as stale rather than applied over, and on the load (fenceReviews), so a
 * section or document loaded in between refuses them too, even at the same revision.
 * @param {import('./bp-agility.js').BpAgility} el @param {unknown} proposal
 * @returns {import('../core/agent-proposal.js').Gate | { ok: false, reason: 'readonly' }}
 */
export function reviewProposal(el, proposal) {
  if (el.readOnly) return { ok: false, reason: 'readonly' };
  const step = (/** @type {Section} */ section, /** @type {any} */ op) => applyEditorOp(section, op);
  const result = gateProposal(el.section, proposal, { rev: el.rev, docId: el.docId, step });
  if (!result.ok) return result;
  const shown = frozenCopy(result.review);
  const at = { el, epoch: loads.get(el)?.epoch, docId: el.docId };
  for (const { ops } of [result.review, shown]) for (const op of [ops, ...ops]) reviewed.set(op, at);
  el.emit('proposal', shown);
  return result;
}
