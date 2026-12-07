import { fieldPath } from './binding.js';
import { isDataRecord } from './intent.js';

/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Readonly<{ id: string, name: string, kind: 'human' | 'agent' }>} Author */
/** @typedef {Readonly<{ blockId: string, slot?: string, fieldPath?: string }>} Target */
/** @typedef {Readonly<{ docId: string, rev: string, surface: Surface, target: Target }>} Anchor */
/** @typedef {Readonly<{ id: string, text: string, anchor: Anchor, author: Author }>} Entry */
/** @typedef {Entry & Readonly<{ kind: 'note' }>} Note */
/** @typedef {'approved' | 'resolved'} Decision */
/** @typedef {Entry & Readonly<{ kind: 'proposal', blocking: boolean }>} Thread */
/** @typedef {Thread & Readonly<{ status: Decision, decidedBy: Author }>} ClosedProposal */
/** @typedef {(Thread & Readonly<{ status: 'open' }>) | ClosedProposal} Proposal */
/** @typedef {Note | Proposal} Annotation */
/** @typedef {import('./binding.js').BindingBlock & { blocks?: readonly Block[] }} Block */
/** @typedef {{ docId: string, rev: string, surface: Surface | 'mail', blocks: readonly Block[],
 *   schema?: { fields: readonly { name: string }[] } }} Snapshot */
/** @typedef {Readonly<{ state: 'current' | 'stale' } | {
 *   state: 'orphaned', reason: 'block-missing' | 'slot-missing' | 'field-missing'
 * }>} Location */
/** @typedef {Readonly<{ annotation: Annotation, location: Location }>} Review */

/** @param {unknown} value @param {string} key @returns {unknown} */
function own(value, key) {
  if (!isDataRecord(value)) return;
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (entry?.enumerable && Object.hasOwn(entry, 'value')) return entry.value;
}

/** @param {unknown} value @param {string} label */
function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} needs nonempty text`);
  return value;
}

/** @param {unknown} value @returns {Surface} */
function surfaceOf(value) {
  if (value === 'mail') return 'email';
  if (value === 'web' || value === 'email' || value === 'tui') return value;
  throw new TypeError('Unknown review surface');
}

/** @param {unknown} source @returns {Author} */
function authorOf(source) {
  const kind = own(source, 'kind');
  if (kind !== 'human' && kind !== 'agent') throw new TypeError('Review authors need a human or agent kind');
  return Object.freeze({
    id: requiredText(own(source, 'id'), 'Author ID'), name: requiredText(own(source, 'name'), 'Author name'), kind,
  });
}

/** @param {unknown} source @returns {Anchor} */
function anchorOf(source) {
  const target = own(source, 'target');
  const blockId = requiredText(own(target, 'blockId'), 'Block ID');
  const slot = own(target, 'slot');
  const field = own(target, 'fieldPath');
  const path = fieldPath(field);
  if (field !== undefined && !path) throw new TypeError('Review targets need safe field paths');
  return Object.freeze({
    docId: requiredText(own(source, 'docId'), 'Document ID'),
    rev: requiredText(own(source, 'rev'), 'Revision'),
    surface: surfaceOf(own(source, 'surface')),
    target: Object.freeze({
      blockId, ...(slot !== undefined && { slot: requiredText(slot, 'Slot') }),
      ...(path && { fieldPath: path.join('.') }),
    }),
  });
}

/** @param {unknown} value @param {boolean} blocking */
function decisionAuthor(value, blocking) {
  const author = authorOf(value);
  if (blocking && author.kind !== 'human') throw new TypeError('A blocking proposal needs a named human decision');
  return author;
}

/** Validate stored annotation data and return a detached, immutable record.
 * @param {unknown} input @returns {Annotation}
 */
export function normalizeBlockAnnotation(input) {
  const kind = own(input, 'kind');
  const status = own(input, 'status');
  const reviewer = own(input, 'decidedBy');
  const blocking = own(input, 'blocking');
  const entry = {
    id: requiredText(own(input, 'id'), 'Annotation ID'),
    text: requiredText(own(input, 'text'), 'Annotation'),
    anchor: anchorOf(own(input, 'anchor')),
    author: authorOf(own(input, 'author')),
  };
  if (kind === 'note' && status === undefined && reviewer === undefined && blocking === undefined)
    return Object.freeze({ ...entry, kind });
  if (kind !== 'proposal' || (blocking !== undefined && typeof blocking !== 'boolean'))
    throw new TypeError('Invalid review annotation kind or blocking setting');

  /** @type {Thread} */ const proposal = { ...entry, kind, blocking: blocking !== false };
  if (status === undefined || status === 'open') {
    if (reviewer !== undefined) throw new TypeError('An open proposal has no decision author');
    return Object.freeze({ ...proposal, status: 'open' });
  }
  if (status === 'approved' || status === 'resolved')
    return Object.freeze({ ...proposal, status, decidedBy: decisionAuthor(reviewer, proposal.blocking) });
  throw new TypeError('Unknown proposal status');
}

/** Open a proposal or add a note using attribution supplied by the caller.
 * @param {unknown} input @returns {Annotation}
 */
export function createBlockAnnotation(input) {
  if (own(input, 'status') !== undefined || own(input, 'decidedBy') !== undefined)
    throw new TypeError('New annotations cannot carry a decision or status');
  return normalizeBlockAnnotation(input);
}

/** Apply a decision with the authenticated author supplied by the caller. Approval may be followed by resolution.
 * @param {unknown} input @param {Decision} status @param {unknown} author @returns {ClosedProposal}
 */
export function decideProposalThread(input, status, author) {
  if (status !== 'approved' && status !== 'resolved') throw new TypeError('Unknown proposal decision');
  const proposal = normalizeBlockAnnotation(input);
  if (proposal.kind !== 'proposal' || proposal.status === 'resolved' || proposal.status === status)
    throw new TypeError('Invalid proposal transition');
  return Object.freeze({ ...proposal, status, decidedBy: decisionAuthor(author, proposal.blocking) });
}

/** @param {readonly Block[]} blocks */
function indexBlocks(blocks) {
  if (!Array.isArray(blocks)) throw new TypeError('A review snapshot needs a block list');
  /** @type {Map<string, Block>} */ const index = new Map();
  for (const block of blocks) visit(block);
  return index;

  /** @param {Block} block */
  function visit(block) {
    const id = requiredText(own(block, 'id'), 'Block ID');
    if (index.has(id)) throw new TypeError('Review block IDs must be unique');
    index.set(id, block);
    const children = own(block, 'blocks');
    if (Array.isArray(children)) for (const child of children) visit(child);
  }
}

/** @param {Block} block @param {string} field */
function referencesField(block, field) {
  if (own(own(block, 'binding'), 'field') === field) return true;
  const refs = [own(own(block, 'intent'), 'boundFieldRefs'), own(block, 'boundFieldRefs')];
  return refs.some((list) => Array.isArray(list) && list.includes(field));
}

/** @param {Anchor} anchor @param {string} rev @param {Block | undefined} block
 * @param {Set<string> | undefined} fields @returns {Location}
 */
function locate(anchor, rev, block, fields) {
  const { slot, fieldPath: field } = anchor.target;
  if (!block) return Object.freeze({ state: 'orphaned', reason: 'block-missing' });
  if (slot !== undefined && own(own(block, 'slots'), slot) === undefined)
    return Object.freeze({ state: 'orphaned', reason: 'slot-missing' });
  if (field !== undefined && (!referencesField(block, field) || (fields && !fields.has(field))))
    return Object.freeze({ state: 'orphaned', reason: 'field-missing' });
  return Object.freeze({ state: anchor.rev === rev ? 'current' : 'stale' });
}

/** Report review state for one current document and surface, preserving input order within each list.
 * Revision IDs are opaque. A surviving target on another revision is stale. Missing targets remain orphaned
 * in the report, and open blocking proposals still gate publishing. When supplied, schema is authoritative
 * for field existence. An unset field value does not remove a binding.
 * @param {readonly unknown[]} annotations @param {Snapshot} snapshot
 */
export function reviewBlockAnnotations(annotations, snapshot) {
  const docId = requiredText(snapshot.docId, 'Document ID');
  const rev = requiredText(snapshot.rev, 'Revision');
  const surface = surfaceOf(snapshot.surface);
  const blocks = indexBlocks(snapshot.blocks);
  const fields = snapshot.schema && new Set(snapshot.schema.fields.map(({ name }) => name));
  /** @type {Review[]} */ const blockers = [], informational = [], closed = [];
  for (const input of annotations) {
    const annotation = normalizeBlockAnnotation(input);
    const { anchor } = annotation;
    if (anchor.docId !== docId || anchor.surface !== surface) continue;
    const location = locate(anchor, rev, blocks.get(anchor.target.blockId), fields);
    const review = Object.freeze({ annotation, location });
    if (annotation.kind === 'proposal' && annotation.status !== 'open') closed.push(review);
    else if (annotation.kind === 'proposal' && annotation.blocking) blockers.push(review);
    else informational.push(review);
  }
  return Object.freeze({
    allowed: blockers.length === 0,
    blockers: Object.freeze(blockers), informational: Object.freeze(informational), closed: Object.freeze(closed),
  });
}
