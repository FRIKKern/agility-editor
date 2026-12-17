// M6: an agent's proposal is one batch of seam 2 ops for drafts.<id> (seam 2 rule 5). Before a person sees it, the
// batch is copied as plain data without running any of its code (copyData), replayed with the editor's own verbs on
// a detached section, and the section after every op is held to seam 1. One fault refuses the whole batch, so a
// person only ever reviews a proposal whose every step keeps the page valid. Nothing here writes: the person accepts.

import { PERSON } from '../history/stack.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { validateSection } from '../model/place.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applySectionOp } from '../ops/patch-block.js';
import { OpRefused } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { blockFindings, deepFreeze } from './block-findings.js';

/** @import { Finding, Section } from '../model/types.js' */
/** @typedef {(section: Section, op: any) => { section: Section }} Step */
/** @typedef {{ actor: string, docId: string, label: string, ifRev: string | null, ops: any[], section: Section,
 *   opsApplied: number }} Review */
/** @typedef {{ ok: true, review: Review }
 *   | { ok: false, reason: 'invalid-proposal', findings: Finding[] }
 *   | { ok: false, reason: 'stale-revision' }} Gate */

export const MAX_PROPOSAL_OPS = 64;
const DRAFT = /^drafts\.[^\s.][^\s]*$/;
const ENVELOPE = ['actor', 'docId', 'label', 'ifRev', 'ops'];
const COMMON = ['op', 'section', 'ifRev'];
/** The seam 2 verbs an agent may propose, and each one's own fields. Host-local verbs are not among them. */
const VERBS = new Map([
  ['place', ['frame', 'id', 'area', 'z', 'focal', 'derived']],
  ['relate', ['relation', 'at']],
  ['unrelate', ['index']],
  ['pin-frame', ['frame', 'pin', 'places']],
  ['set-section-variant', ['variant']],
  ['patch-block', ['id', 'set']],
  ['insert-after', ['afterId', 'block']],
  ['remove-block', ['id']],
]);

/** Each Refused made here. A caught value is looked up, never asked what it is: instanceof on a revoked proxy
 * throws. @type {WeakSet<object>} */
const REFUSED = new WeakSet();

class Refused extends Error {
  /** @param {Finding[]} findings */
  constructor(findings) {
    super(findings[0].message);
    this.findings = findings;
    REFUSED.add(this);
  }
}

/** @param {unknown} error @returns {error is Refused} */
const isRefused = (error) => REFUSED.has(/** @type {object} */ (error));

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new Refused([{ code, path, message }]);
}

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.trim().length > 0;
/** @param {unknown} value @returns {value is Record<string, any>} */
const isRecord = (value) => !Array.isArray(value) && isDataRecord(value);

/** Seam 1 holds, and every block has a type and an id no other block in the section has.
 * @param {unknown} section @param {string} at @returns {Finding[]} */
export function sectionFindings(section, at) {
  const out = validateSection(section).map((f) => ({ ...f, path: f.path ? `${at}.${f.path}` : at }));
  const blocks = /** @type {any} */ (section)?.blocks;
  if (!named(/** @type {any} */ (section)?.id))
    out.push({ code: 'section-id', path: `${at}.id`, message: 'a section has an id' });
  if (!Array.isArray(blocks)) return out;
  const ids = new Set();
  blocks.forEach((block, index) => {
    const path = `${at}.blocks.${index}`;
    if (!isRecord(block) || !named(block.id) || !named(block.type))
      out.push({ code: 'block', path, message: 'a block has a type and an id' });
    else if (ids.has(block.id))
      out.push({ code: 'block-duplicate', path: `${path}.id`, message: `${block.id} is taken` });
    else ids.add(block.id);
  });
  return out;
}

/** The section verbs plus the block-list verbs, as a host that accepts ops applies them. @type {Step} */
function sectionStep(section, op) {
  if (op.op === 'insert-after') return applyInsertAfter(section, op);
  if (op.op === 'remove-block') return applyRemoveBlock(section, op);
  return applySectionOp(section, op);
}

/** @param {any} op @param {string} at @param {string} actor */
function checkOp(op, at, actor) {
  if (!isRecord(op) || !VERBS.has(op.op))
    refuse('op', `${at}.op`, `an agent proposes ${[...VERBS.keys()].join(', ')}`);
  const own = /** @type {string[]} */ (VERBS.get(op.op));
  for (const key of Object.keys(op))
    if (!COMMON.includes(key) && !own.includes(key)) refuse('op-field', `${at}.${key}`, `${op.op} has no ${key}`);
  if (op.section !== undefined && !named(op.section)) refuse('op-field', `${at}.section`, 'section is an id');
  // A pin says who pinned the frame. An agent signs its own; a person's name is a person's to give.
  if (op.op === 'pin-frame' && isRecord(op.pin) && op.pin.by !== actor)
    refuse('pin-by', `${at}.pin.by`, `an agent's pin is signed ${actor}`);
}

/**
 * Hold a proposal to the page's invariants before a person reviews it. `section` is the section the person sees,
 * `rev` its revision and `docId` its document; a proposal or op fenced on another revision is stale, and one for
 * another document is refused. `step` is the verb set that applies an op on acceptance (the element passes its own);
 * it defaults to the seam 2 verbs in ops/. The review is frozen, and each of its ops carries the reviewed section
 * and revision as its section and ifRev, so an edit made after the review makes acceptance stale (commit.js refuses
 * the batch). A revision can repeat when a section is loaded again; the element fences that (element/proposal-door.js).
 * Null options read as none; options that throw when read (a hostile or revoked proxy) refuse it at `options`.
 * @param {unknown} section @param {unknown} proposal
 * @param {{ rev?: string, docId?: string, step?: Step } | null} [options] @returns {Gate}
 */
export function gateProposal(section, proposal, options) {
  let at = 'options';
  try {
    const { rev, docId: open, step = sectionStep } = options ?? {};
    at = 'proposal';
    const draft = copyData(proposal, at, (path, message) => refuse('data', path, message));
    if (!isRecord(draft)) refuse('proposal', at, 'a proposal is { actor, docId, ops }');
    for (const key of Object.keys(draft))
      if (!ENVELOPE.includes(key)) refuse('proposal-field', `${at}.${key}`, `a proposal has no ${key}`);
    const { actor, docId, label = 'Agent proposal', ifRev = rev ?? null, ops } = draft;
    if (!named(actor) || actor === PERSON) refuse('actor', `${at}.actor`, 'an agent proposes under its own name');
    if (typeof docId !== 'string' || !DRAFT.test(docId))
      refuse('draft-only', `${at}.docId`, 'an agent proposes to drafts.<id> only');
    if (open !== undefined && docId !== draftOf(open))
      refuse('doc-id', `${at}.docId`, `the proposal is for ${docId}, and ${draftOf(open) || 'no document'} is open`);
    if (typeof label !== 'string') refuse('label', `${at}.label`, 'label is words');
    if (ifRev !== null && !named(ifRev)) refuse('ifRev', `${at}.ifRev`, 'ifRev is a revision');
    if (!Array.isArray(ops) || ops.length < 1 || ops.length > MAX_PROPOSAL_OPS)
      refuse('op-count', `${at}.ops`, `a proposal has 1 to ${MAX_PROPOSAL_OPS} ops`);
    if ((rev !== undefined && ifRev !== rev) || ops.some((op) => isRecord(op) && op.ifRev !== undefined
      && op.ifRev !== ifRev)) return { ok: false, reason: 'stale-revision' };

    at = 'section';
    let next = /** @type {Section} */ (copyData(section, at, (path, message) => refuse('data', path, message)));
    const base = sectionFindings(next, at);
    if (base.length) throw new Refused(base);
    for (const [index, op] of ops.entries()) {
      at = `proposal.ops.${index}`;
      checkOp(op, at, actor);
      next = step(next, structuredClone(op)).section;
      const faults = sectionFindings(next, at);
      // A new block's words and links meet the rules an edit to them would (block-findings.js).
      const added = op.op === 'insert-after' ? next.blocks.findIndex(({ id }) => id === op.block?.id) : -1;
      if (!faults.length && added >= 0) faults.push(...blockFindings(next, added, `${at}.block`));
      if (faults.length) throw new Refused(faults);
    }
    // Each op names the section it was reviewed on, so it never lands on another one (each verb refuses it).
    const fenced = ops.map((op) => ({ ...op, section: op.section ?? next.id, ...(ifRev !== null && { ifRev }) }));
    const review = { actor, docId, label, ifRev, ops: fenced, section: next, opsApplied: ops.length };
    return { ok: true, review: frozenCopy(review) };
  } catch (error) {
    return { ok: false, reason: 'invalid-proposal', findings: findingsOf(error, at) };
  }
}

/** The draft id an agent writes for an open document: `drafts.<id>`; '' when no document is open.
 * @param {string} id */
const draftOf = (id) => !named(id) ? '' : id.startsWith('drafts.') ? id : `drafts.${id}`;

/** A deep-frozen copy, so no reader of a review can change what the person accepts.
 * @template T @param {T} value @returns {T} */
export const frozenCopy = (value) => deepFreeze(structuredClone(value));

/** @param {unknown} error @param {string} at @returns {Finding[]} */
function findingsOf(error, at) {
  if (isRefused(error)) return error.findings;
  try {
    if (error instanceof OpRefused) {
      if (!error.findings.length) return [{ code: error.code, path: at, message: error.message }];
      return error.findings.map((f) => ({ ...f, path: f.path ? `${at}.${f.path}` : at }));
    }
  } catch { /* a thrown value that throws when read is a plain refusal */ }
  // A revoked proxy, a throwing trap or an op a verb cannot read: nothing of it reaches a person.
  return [{ code: 'data', path: at, message: 'expected plain JSON data the editor can apply' }];
}
