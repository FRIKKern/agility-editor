import { applyReplaceOp } from '../core/doc-search.js';
import { isDataRecord } from '../model/intent.js';
import { applyBlockBinding, isBlockBindingOp } from '../ops/block-binding.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { applyOp, OpRefused } from '../ops/place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../core/doc-search.js').Patch & { section?: string }} PatchOp */
/** @typedef {import('../ops/block-binding.js').BlockBindingOp} BlockBindingOp */
/** @typedef {import('../ops/place.js').ArrangeOp | import('../ops/patch-block.js').PatchBlockOp | PatchOp
 *   | BlockBindingOp} EditorOp */
/** @typedef {{ status: 'pass' | 'fail', rev: string | number, [key: string]: unknown }} ProofBundle */
/** @typedef {{ docId: string, dataset: string, rev: string }} ProofScope */
/** @typedef {(scope: ProofScope) => ProofBundle | null | Promise<ProofBundle | null>} ProofProvider */

/**
 * Host-local ops are for a host that keeps its own draft; they are not seam 2 verbs, so a host that sends ops to an
 * acceptor gets them refused. @param {EditorOp[]} ops @param {boolean} accepting @returns {Error | null}
 */
export function hostLocalRefusal(ops, accepting) {
  const local = accepting ? ops.find(isBlockBindingOp) : undefined;
  return local ? Object.assign(new Error(`${local.op} is host-local; a host that accepts ops cannot send it`),
    { code: 'unsupported-op' }) : null;
}

/** @param {Section} section @param {EditorOp} op @returns {{ section: Section, inverse: EditorOp }} */
export function applyEditorOp(section, op) {
  if (isBlockBindingOp(op)) return applyBlockBinding(section, op);
  if (op?.op !== 'patch-block') return applyOp(section, op);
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

export function checkEditorOps(/** @type {Section} */ base, /** @type {EditorOp[]} */ ops) {
  ops.reduce((section, op) => applyEditorOp(section, op).section, base);
}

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
      return bundle?.status === 'pass' && (typeof bundle.rev === 'string' || typeof bundle.rev === 'number')
        && String(bundle.rev) === rev;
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
