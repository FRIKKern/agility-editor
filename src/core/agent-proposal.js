// M6: an agent's proposal is one batch of seam 2 ops for drafts.<id> (seam 2 rule 5). Before a person sees it, the
// batch is copied as plain data without running its code, replayed with the editor's own verbs on
// a detached section, and the section after every op is held to seam 1. One fault refuses the whole batch, so a
// person only ever reviews a proposal whose every step keeps the page valid. Nothing here writes: the person accepts.
// The proposal, section and options are read once per call as own data (agent-proposal-read.js): no getter runs, a
// key only Object.prototype holds is unset, a shared or deep branch is one data finding, and built-ins are taken at
// load.

import { PERSON } from '../history/stack.js';
import { validateSection } from '../model/place.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applySectionOp } from '../ops/patch-block.js';
import { OpRefused } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { append, blockAt, cloned, holds, isList, isRecord, matches, named, own, put, reader, starts, under }
  from './agent-proposal-read.js';
import { blockFindings, deepFreeze } from './block-findings.js';

/** @import { Finding, Section } from '../model/types.js' */
/** @typedef {import('../ops/place.js').ArrangeOp | import('../ops/patch-block.js').PatchBlockOp
 *   | import('../ops/insert-after.js').InsertAfterOp | import('../ops/insert-after.js').RemoveBlockOp} AgentOp */
/** @typedef {(section: Section, op: AgentOp) => { section: Section }} Step */
/** @typedef {AgentOp & { section: string, ifRev?: string, area?: number[] }} ReviewedOp */
/** @typedef {{ actor: string, docId: string, label: string, ifRev: string | null, ops: ReviewedOp[], section: Section,
 *   opsApplied: number }} Review */
/** @typedef {{ ok: true, review: Review }
 *   | { ok: false, reason: 'invalid-proposal', findings: Finding[] }
 *   | { ok: false, reason: 'stale-revision' }} Gate */

export const MAX_PROPOSAL_OPS = 64;
const DRAFT = /^drafts\.[^\s.][^\s]*$/;
const ENVELOPE = ['actor', 'docId', 'label', 'ifRev', 'ops'];
const COMMON = ['op', 'section', 'ifRev'];
/** The seam 2 verbs an agent may propose, and each one's own fields. Host-local verbs are not among them. */
/** @type {Record<string, string[]>} */
const VERBS = { __proto__: null, place: ['frame', 'id', 'area', 'z', 'focal', 'derived'], relate: ['relation', 'at'],
  unrelate: ['index'], 'pin-frame': ['frame', 'pin', 'places'], 'set-section-variant': ['variant'],
  'patch-block': ['id', 'set'], 'insert-after': ['afterId', 'block'], 'remove-block': ['id'] };
const VERB_NAMES = 'place, relate, unrelate, pin-frame, set-section-variant, patch-block, insert-after, remove-block';
const ownKeys = Reflect.ownKeys, apply = Reflect.apply, hasOwn = Object.hasOwn;
const weakHas = WeakSet.prototype.has, weakAdd = WeakSet.prototype.add;

/** Each Refused made here. A caught value is looked up, never asked what it is: instanceof on a revoked proxy
 * throws. @type {WeakSet<object>} */
const REFUSED = new WeakSet();

class Refused extends Error {
  /** @param {Finding[]} findings */
  constructor(findings) {
    super(findings[0].message);
    this.findings = findings;
    apply(weakAdd, REFUSED, [this]);
  }
}

/** @param {unknown} error @returns {error is Refused} */
const isRefused = (error) => apply(weakHas, REFUSED, [/** @type {object} */ (error)]);

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new Refused([{ code, path, message }]);
}

/** Seam 1 holds, and every block has a type and an id no other block in the section has. `section` is a copy.
 * @param {unknown} section @param {string} at @returns {Finding[]} */
function copyFindings(section, at) {
  const out = under(validateSection(section), at);
  const blocks = own(section, 'blocks');
  if (!named(own(section, 'id'))) append(out, { code: 'section-id', path: `${at}.id`, message: 'a section has an id' });
  if (!isList(blocks)) return out;
  /** @type {Record<string, true>} */ const ids = { __proto__: null };
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index], path = `${at}.blocks.${index}`, id = own(block, 'id');
    if (!isRecord(block) || !named(id) || !named(own(block, 'type')))
      append(out, { code: 'block', path, message: 'a block has a type and an id' });
    else if (apply(hasOwn, undefined, [ids, id]))
      append(out, { code: 'block-duplicate', path: `${path}.id`, message: `${id} is taken` });
    else put(ids, id, true);
  }
  return out;
}

/** The same findings for a caller's section, read once as own data; a section that is not data is one finding, but a
 * primitive such as undefined in a field seam 1 ignores is kept, as validateSection reads it.
 * @param {unknown} section @param {string} at @returns {Finding[]} */
export function sectionFindings(section, at) {
  try {
    return copyFindings(reader((path, message) => refuse('data', path, message)).data(section, at, true), at);
  } catch (error) {
    return findingsOf(error, at);
  }
}

/** The section verbs plus the block-list verbs, as a host that accepts ops applies them. @type {Step} */
function sectionStep(section, op) {
  const verb = own(op, 'op');
  if (verb === 'insert-after') return applyInsertAfter(section, op);
  if (verb === 'remove-block') return applyRemoveBlock(section, op);
  return applySectionOp(section, op);
}

/** @param {unknown} op @param {string} at @param {string} actor */
function checkOp(op, at, actor) {
  const verb = own(op, 'op');
  if (!isRecord(op) || typeof verb !== 'string' || !apply(hasOwn, undefined, [VERBS, verb]))
    refuse('op', `${at}.op`, `an agent proposes ${VERB_NAMES}`);
  const fields = VERBS[verb], keys = apply(ownKeys, undefined, [op]);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]);
    if (!holds(COMMON, key) && !holds(fields, key)) refuse('op-field', `${at}.${key}`, `${verb} has no ${key}`);
  }
  const section = own(op, 'section'), pin = own(op, 'pin');
  if (section !== undefined && !named(section)) refuse('op-field', `${at}.section`, 'section is an id');
  // A pin says who pinned the frame. An agent signs its own; a person's name is a person's to give.
  if (verb === 'pin-frame' && isRecord(pin) && own(pin, 'by') !== actor)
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
    const read = reader((path, message) => refuse('data', path, message));
    const rev = read.option(options, 'rev'), open = read.option(options, 'docId');
    const stepOption = read.option(options, 'step');
    const step = /** @type {Step} */ (stepOption === undefined ? sectionStep : stepOption);
    at = 'proposal';
    const draft = read.data(proposal, at);
    if (!isRecord(draft)) refuse('proposal', at, 'a proposal is { actor, docId, ops }');
    const keys = apply(ownKeys, undefined, [draft]);
    for (let i = 0; i < keys.length; i++) {
      const key = /** @type {string} */ (keys[i]);
      if (!holds(ENVELOPE, key)) refuse('proposal-field', `${at}.${key}`, `a proposal has no ${key}`);
    }
    const actor = own(draft, 'actor'), docId = own(draft, 'docId'), ops = own(draft, 'ops');
    const words = own(draft, 'label'), fenceRev = own(draft, 'ifRev');
    const label = words === undefined ? 'Agent proposal' : words;
    const ifRev = fenceRev === undefined ? rev ?? null : fenceRev;
    if (!named(actor) || actor === PERSON) refuse('actor', `${at}.actor`, 'an agent proposes under its own name');
    if (typeof docId !== 'string' || !matches(DRAFT, docId))
      refuse('draft-only', `${at}.docId`, 'an agent proposes to drafts.<id> only');
    if (open !== undefined && docId !== draftOf(open))
      refuse('doc-id', `${at}.docId`, `the proposal is for ${docId}, and ${draftOf(open) || 'no document'} is open`);
    if (typeof label !== 'string') refuse('label', `${at}.label`, 'label is words');
    if (ifRev !== null && !named(ifRev)) refuse('ifRev', `${at}.ifRev`, 'ifRev is a revision');
    if (!isList(ops) || ops.length < 1 || ops.length > MAX_PROPOSAL_OPS)
      refuse('op-count', `${at}.ops`, `a proposal has 1 to ${MAX_PROPOSAL_OPS} ops`);
    if (rev !== undefined && ifRev !== rev) return { ok: false, reason: 'stale-revision' };
    for (let i = 0; i < ops.length; i++) {
      const fence = own(ops[i], 'ifRev');
      if (isRecord(ops[i]) && fence !== undefined && fence !== ifRev) return { ok: false, reason: 'stale-revision' };
    }

    at = 'section';
    let next = /** @type {Section} */ (read.data(section, at));
    const base = copyFindings(next, at);
    if (base.length) throw new Refused(base);
    for (let index = 0; index < ops.length; index++) {
      const op = ops[index];
      at = `proposal.ops.${index}`;
      checkOp(op, at, actor);
      next = step(next, /** @type {AgentOp} */ (cloned(op))).section;
      const faults = copyFindings(next, at);
      // A new block's words and links meet the rules an edit to them would (block-findings.js).
      const added = own(op, 'op') === 'insert-after' ? blockAt(next, own(own(op, 'block'), 'id')) : -1;
      if (!faults.length && added >= 0) {
        const more = blockFindings(next, added, `${at}.block`);
        for (let i = 0; i < more.length; i++) append(faults, more[i]);
      }
      if (faults.length) throw new Refused(faults);
    }
    // Each op names the section it was reviewed on, so it never lands on another one (each verb refuses it).
    /** @type {ReviewedOp[]} */ const fenced = [];
    for (let i = 0; i < ops.length; i++) {
      const op = /** @type {AgentOp} */ (ops[i]);
      append(fenced, { ...op, section: own(op, 'section') ?? own(next, 'id'), ...(ifRev !== null && { ifRev }) });
    }
    const review = { actor, docId, label, ifRev, ops: fenced, section: next, opsApplied: ops.length };
    return { ok: true, review: frozenCopy(review) };
  } catch (error) {
    return { ok: false, reason: 'invalid-proposal', findings: findingsOf(error, at) };
  }
}

/** The draft id an agent writes for an open document: `drafts.<id>`; '' when no document is open.
 * @param {string} id */
const draftOf = (id) => !named(id) ? '' : starts(id, 'drafts.') ? id : `drafts.${id}`;

/** A deep-frozen copy, so no reader of a review can change what the person accepts.
 * @template T @param {T} value @returns {T} */
export const frozenCopy = (value) => deepFreeze(cloned(value));

/** @param {unknown} error @param {string} at @returns {Finding[]} */
function findingsOf(error, at) {
  if (isRefused(error)) return error.findings;
  try {
    if (error instanceof OpRefused) {
      if (!error.findings.length) return [{ code: error.code, path: at, message: error.message }];
      return under(error.findings, at);
    }
  } catch { /* a thrown value that throws when read is a plain refusal */ }
  // A revoked proxy, a throwing trap or an op a verb cannot read: nothing of it reaches a person.
  return [{ code: 'data', path: at, message: 'expected plain JSON data the editor can apply' }];
}
