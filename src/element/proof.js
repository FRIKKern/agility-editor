import { NOT_CHECKED, NOTHING_TO_CHECK } from '../chrome/bar.js';
import { frozenCopy, gateProposal } from '../core/agent-proposal.js';
import { applyReplaceOp } from '../core/doc-search.js';
import { proofIssues } from '../core/proof-issues.js';
import { isDataRecord } from '../model/intent.js';
import { siteStylesFindings } from '../model/site-styles.js';
import { applyBlockBinding, isBlockBindingOp } from '../ops/block-binding.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { applyAppendBlock } from '../ops/append-block.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyRemoveBlock, restoreRemovedBlock } from '../ops/remove-block.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../core/doc-search.js').Patch & { section?: string }} PatchOp */
/** @typedef {import('../ops/insert-after.js').InsertAfterOp | import('../ops/append-block.js').AppendBlockOp
 *   | import('../ops/insert-after.js').RemoveBlockOp} BlockListOp */
/** @typedef {import('../ops/block-binding.js').BlockBindingOp} BlockBindingOp */
/** @typedef {import('../ops/place.js').ArrangeOp | import('../ops/patch-block.js').PatchBlockOp | PatchOp
 *   | BlockBindingOp | BlockListOp | import('../ops/move-block.js').MoveBlockOp} EditorOp */
/** @typedef {import('../ops/remove-block.js').RestoreOp} RestoreOp */
/** @typedef {{ status: 'pass' | 'fail', rev: string | number, [key: string]: unknown }} ProofBundle */
/** @typedef {{ docId: string, dataset: string, rev: string }} ProofScope */
/** @typedef {(scope: ProofScope) => ProofBundle | null | Promise<ProofBundle | null>} ProofProvider */

// The seam 2 verbs that add or take out a block; a + Block gesture sends insert-afters with its place ops as one
// batch. append-block is listed so it is refused with its reason (it goes to the document's top level, not here).
const BLOCK_VERBS = {
  'insert-after': applyInsertAfter, 'append-block': applyAppendBlock, 'remove-block': applyRemoveBlock,
};
/** @param {EditorOp} op @returns {op is BlockListOp} */
const isBlockListOp = (op) => typeof op?.op === 'string' && Object.hasOwn(BLOCK_VERBS, op.op);

/**
 * A host that takes ops reads `pin-frame` with `pin: null` as seam 2 rule 2 says: unpin, keep the frame. So with such
 * a host, the Undo of an edit that stored a wide-only section's compact frame keeps it as `{ cols: 8 }`, drawn as the
 * frame the section implied, instead of taking it out (`implied`, host-local): editor and host hold the same section.
 * @param {{ section: Section, inverse: any }} result
 */
function asHostReads({ section, inverse }) {
  if (inverse?.op !== 'pin-frame' || !Object.hasOwn(inverse, 'implied')) return { section, inverse };
  const { implied: _, ...kept } = inverse;
  return { section, inverse: kept };
}

/** @param {Section} section @param {EditorOp | RestoreOp} op @param {boolean} [local] @param {boolean} [replaying]
 * @returns {{ section: Section, inverse: EditorOp | RestoreOp }} */
export function applyEditorOp(section, op, local = false, replaying = false) {
  if (op?.op === 'restore-removed-block') return restoreRemovedBlock(section, op);
  if (isBlockBindingOp(op)) return applyBlockBinding(section, op);
  if (isBlockListOp(op)) return op.op === 'remove-block'
    ? applyRemoveBlock(section, op, local, replaying) : BLOCK_VERBS[op.op](section, op);
  if (op?.op === 'move-block') throw new OpRefused('op', 'Moving a child requires contract 0.2');
  if (op?.op !== 'patch-block') return local ? applyOp(section, op) : asHostReads(applyOp(section, op));
  if ('set' in op) return applyBlockPatch(section, op);
  if (op.section !== undefined && op.section !== section.id)
    throw new OpRefused('section', 'The patch names a different section');
  if (!isDataRecord(op.patch) || !Object.keys(op.patch).length
    || ['heading', 'text', 'content'].some((key) => Object.hasOwn(op.patch, key) && op.patch[key] == null)) {
    throw new OpRefused('patch', 'A patch must update existing content slots');
  }
  const { section: { blocks }, inverse } = applyReplaceOp({ blocks: section.blocks }, op);
  const patch = /** @type {PatchOp} */ (inverse);
  return {
    section: { ...section, blocks },
    inverse: op.section === undefined ? patch : { ...patch, section: op.section },
  };
}

/** Why Publish request stays shut on a passing check while the section's site styles hold a pair under its floor, or
 * one that cannot be checked: a host whose check did not grade them does not open Publish for them. */
export const SITE_STYLES_REFUSED = 'Fix the site styles first';

export const editorRev = (/** @type {unknown} */ value = null) => typeof value === 'string' && value ? value : '0';

/** @param {import('./bp-agility.js').BpAgility} el @returns {ProofScope} */
export function proofScope(el) {
  return { docId: el.docId, dataset: el.getAttribute('dataset') ?? '', rev: el.rev };
}

/** @param {import('./bp-agility.js').BpAgility} el @param {(name: string, detail: object) => void} emit */
export function requestPublish(el, emit) {
  if (!el.readOnly && el.isProofClean()) {
    emit('publish-request', { ...proofScope(el), bundle: el.proofBundle });
  }
}

/** @param {() => void} sync @param {(name: string, detail: object) => void} emit */
export function createProofState(sync, emit) {
  /** @type {ProofBundle | null} */ let bundle = null;
  /** @type {ProofProvider | null} */ let provider = null;
  let generation = 0;

  function clear() {
    generation += 1;
    bundle = null;
    return generation;
  }

  function setProof(/** @type {ProofBundle | null} */ value) {
    const started = clear();
    try {
      const copy = structuredClone(value ?? null);
      if (started === generation) bundle = copy;
    } finally { sync(); }
  }

  const matches = (/** @type {string} */ rev) =>
    (typeof bundle?.rev === 'string' || typeof bundle?.rev === 'number') && String(bundle.rev) === rev;

  return {
    clear,
    get proofBundle() { return structuredClone(bundle); },
    get proofProvider() { return provider; },
    set proofProvider(fn) {
      if (fn === provider) return;
      provider = typeof fn === 'function' ? fn : null;
      setProof(null);
    },
    setProof,
    isClean(/** @type {string} */ rev) {
      return bundle?.status === 'pass' && matches(rev);
    },
    /** @param {string} rev @param {boolean} ready @param {{ blocks?: unknown[] } | null} [section] */
    blocker(rev, ready, section) {
      if (section && !section.blocks?.length) return NOTHING_TO_CHECK;
      if (!matches(rev)) return NOT_CHECKED;
      if (bundle.status === 'pass') {
        if (!ready || !section) return 'Finish the current edit first';
        return siteStylesFindings(section).length ? SITE_STYLES_REFUSED : '';
      }
      const { failed, count } = proofIssues(bundle.laws);
      return failed.length === 1 && count === 1 ? 'Fix the issue in Proof first' : 'Fix the issues in Proof first';
    },
    async run(/** @type {ProofScope} */ scope) {
      const request = provider, started = clear();
      sync();
      if (!request || started !== generation) return null;
      const result = await request(scope) ?? null;
      if (started === generation) {
        setProof(result);
        if (generation === started + 1) emit('proof', { bundle: structuredClone(bundle) });
      }
      return result;
    },
  };
}

/**
 * The one way an agent's proposal reaches the person at this canvas: it must name this canvas's document, it is
 * replayed with the verbs Accept will run (applyEditorOp) and held to seam 1 (core/agent-proposal.js). Only a
 * proposal that passes is announced, as `bp-agility:proposal` with a frozen copy of the reviewed ops and the section
 * they make. The person accepts with apply(ops, label); the ops are fenced on the reviewed revision, so an edit
 * made in between is refused as stale rather than applied over.
 * @param {import('./bp-agility.js').BpAgility} el @param {unknown} proposal
 * @returns {import('../core/agent-proposal.js').Gate | { ok: false, reason: 'readonly' }}
 */
export function reviewProposal(el, proposal) {
  if (el.readOnly) return { ok: false, reason: 'readonly' };
  const step = (/** @type {Section} */ section, /** @type {any} */ op) => applyEditorOp(section, op);
  const result = gateProposal(el.section, proposal, { rev: el.rev, docId: el.docId, step });
  if (result.ok) el.emit('proposal', frozenCopy(result.review));
  return result;
}
