// Review annotations, their anchors, authors and the snapshot they are checked against are read through one reader per
// call (annotation-reads.js): each value once, as own data, with built-ins taken at load. A getter, a prototype member,
// a trap that throws or a revoked proxy supplies nothing, so the checks below refuse it with their own TypeError.
import { fieldPath } from './binding.js';
import {
  Refusal, append, freeze, hasText, mapHolds, mapLookup, mapPut, newList, newMap, newSet, ownValue, readsOnce, setHolds,
  setPut,
} from './annotation-reads.js';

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

/** @typedef {ReturnType<typeof readsOnce>} Reader */
/** @typedef {Record<string, unknown>} Data */

/** @param {unknown} value @param {string} label @returns {string} */
function requiredText(value, label) {
  if (!hasText(value)) throw new Refusal(`${label} needs nonempty text`);
  return value;
}

/** @param {unknown} value @returns {Surface} */
function surfaceOf(value) {
  if (value === 'mail') return 'email';
  if (value === 'web' || value === 'email' || value === 'tui') return value;
  throw new Refusal('Unknown review surface');
}

/** @param {Reader} r @param {unknown} source @returns {Author} */
function authorOf(r, source) {
  const author = r.record(source), kind = author.kind;
  if (kind !== 'human' && kind !== 'agent') throw new Refusal('Review authors need a human or agent kind');
  return freeze({ id: requiredText(author.id, 'Author ID'), name: requiredText(author.name, 'Author name'), kind });
}

/** The path's parts joined by dots, by index. @param {string[]} path */
function joined(path) {
  let out = path[0];
  for (let i = 1; i < path.length; i++) out += `.${path[i]}`;
  return out;
}

/** @param {Reader} r @param {unknown} source @returns {Anchor} */
function anchorOf(r, source) {
  const anchor = r.record(source), target = r.record(anchor.target);
  const blockId = requiredText(target.blockId, 'Block ID');
  const slot = target.slot, field = target.fieldPath;
  const path = fieldPath(field);
  if (field !== undefined && !path) throw new Refusal('Review targets need safe field paths');
  return freeze({
    docId: requiredText(anchor.docId, 'Document ID'),
    rev: requiredText(anchor.rev, 'Revision'),
    surface: surfaceOf(anchor.surface),
    target: freeze({
      blockId, ...(slot !== undefined && { slot: requiredText(slot, 'Slot') }),
      ...(path && { fieldPath: joined(path) }),
    }),
  });
}

/** @param {Reader} r @param {unknown} value @param {boolean} blocking */
function decisionAuthor(r, value, blocking) {
  const author = authorOf(r, value);
  if (blocking && author.kind !== 'human') throw new Refusal('A blocking proposal needs a named human decision');
  return author;
}

/** @param {Reader} r @param {unknown} input @returns {Annotation} */
function normalize(r, input) {
  const stored = r.record(input);
  const kind = stored.kind, status = stored.status, reviewer = stored.decidedBy, blocking = stored.blocking;
  const entry = {
    id: requiredText(stored.id, 'Annotation ID'),
    text: requiredText(stored.text, 'Annotation'),
    anchor: anchorOf(r, stored.anchor),
    author: authorOf(r, stored.author),
  };
  if (kind === 'note' && status === undefined && reviewer === undefined && blocking === undefined)
    return freeze({ ...entry, kind });
  if (kind !== 'proposal' || (blocking !== undefined && typeof blocking !== 'boolean'))
    throw new Refusal('Invalid review annotation kind or blocking setting');

  /** @type {Thread} */ const proposal = { ...entry, kind, blocking: blocking !== false };
  if (status === undefined || status === 'open') {
    if (reviewer !== undefined) throw new Refusal('An open proposal has no decision author');
    return freeze({ ...proposal, status: /** @type {const} */ ('open') });
  }
  if (status === 'approved' || status === 'resolved')
    return freeze({ ...proposal, status: /** @type {Decision} */ (status),
      decidedBy: decisionAuthor(r, reviewer, proposal.blocking) });
  throw new Refusal('Unknown proposal status');
}

/** Validate stored annotation data and return a detached, immutable record.
 * @param {unknown} input @returns {Annotation}
 */
export function normalizeBlockAnnotation(input) {
  return normalize(readsOnce(), input);
}

/** Open a proposal or add a note using attribution supplied by the caller.
 * @param {unknown} input @returns {Annotation}
 */
export function createBlockAnnotation(input) {
  const r = readsOnce(), stored = r.record(input);
  if (stored.status !== undefined || stored.decidedBy !== undefined)
    throw new Refusal('New annotations cannot carry a decision or status');
  return normalize(r, input);
}

/** Apply a decision with the authenticated author supplied by the caller. Approval may be followed by resolution.
 * @param {unknown} input @param {Decision} status @param {unknown} author @returns {ClosedProposal}
 */
export function decideProposalThread(input, status, author) {
  if (status !== 'approved' && status !== 'resolved') throw new Refusal('Unknown proposal decision');
  const r = readsOnce(), proposal = normalize(r, input);
  if (proposal.kind !== 'proposal' || proposal.status === 'resolved' || proposal.status === status)
    throw new Refusal('Invalid proposal transition');
  return freeze({ ...proposal, status, decidedBy: decisionAuthor(r, author, proposal.blocking) });
}

/** Each block's own data by its ID, nested blocks included. @param {Reader} r @param {unknown} blocks */
function indexBlocks(r, blocks) {
  const list = r.list(blocks);
  if (!list) throw new Refusal('A review snapshot needs a block list');
  const index = newMap();
  for (let i = 0; i < list.length; i++) visit(list[i]);
  return index;

  /** @param {unknown} block */
  function visit(block) {
    const data = r.record(block), id = requiredText(data.id, 'Block ID');
    if (mapHolds(index, id)) throw new Refusal('Review block IDs must be unique');
    mapPut(index, id, data);
    const children = r.list(data.blocks);
    if (children === null) throw new Refusal('Review blocks need readable child lists');
    if (children) for (let i = 0; i < children.length; i++) visit(children[i]);
  }
}

/** The schema's field names, or undefined without a schema. @param {Reader} r @param {unknown} schema */
function schemaFields(r, schema) {
  if (!schema) return;
  const fields = r.list(r.record(schema).fields);
  if (!fields) throw new Refusal('A review schema needs a field list');
  const names = newSet();
  for (let i = 0; i < fields.length; i++) {
    const name = r.record(fields[i]).name;
    if (typeof name === 'string') setPut(names, name);
  }
  return names;
}

/** @param {Reader} r @param {Data} block @param {string} field */
function referencesField(r, block, field) {
  if (r.record(block.binding).field === field) return true;
  const refs = [r.list(r.record(block.intent).boundFieldRefs), r.list(block.boundFieldRefs)];
  for (let i = 0; i < refs.length; i++) {
    const list = refs[i];
    if (list) for (let j = 0; j < list.length; j++) if (list[j] === field) return true;
  }
  return false;
}

/** @param {Reader} r @param {Anchor} anchor @param {string} rev @param {Data | undefined} block
 * @param {Set<unknown> | undefined} fields @returns {Location}
 */
function locate(r, anchor, rev, block, fields) {
  // A target without a slot or field path has no own key for it, so read neither through Object.prototype.
  const slot = /** @type {string | undefined} */ (ownValue(anchor.target, 'slot'));
  const field = /** @type {string | undefined} */ (ownValue(anchor.target, 'fieldPath'));
  if (!block) return freeze({ state: 'orphaned', reason: 'block-missing' });
  if (slot !== undefined && r.record(block.slots)[slot] === undefined)
    return freeze({ state: 'orphaned', reason: 'slot-missing' });
  if (field !== undefined && (!referencesField(r, block, field) || (fields && !setHolds(fields, field))))
    return freeze({ state: 'orphaned', reason: 'field-missing' });
  return freeze({ state: anchor.rev === rev ? 'current' : 'stale' });
}

/** Report review state for one current document and surface, preserving input order within each list.
 * Revision IDs are opaque. A surviving target on another revision is stale. Missing targets remain orphaned
 * in the report, and open blocking proposals still gate publishing. When supplied, schema is authoritative
 * for field existence. An unset field value does not remove a binding.
 * @param {readonly unknown[]} annotations @param {Snapshot} snapshot
 */
export function reviewBlockAnnotations(annotations, snapshot) {
  const r = readsOnce(), current = r.record(snapshot);
  const docId = requiredText(current.docId, 'Document ID');
  const rev = requiredText(current.rev, 'Revision');
  const surface = surfaceOf(current.surface);
  const blocks = indexBlocks(r, current.blocks);
  const fields = schemaFields(r, current.schema);
  const list = r.list(annotations);
  if (!list) throw new Refusal('Review annotations need a list');
  /** @type {Review[]} */ const blockers = newList(), informational = newList(), closed = newList();
  for (let i = 0; i < list.length; i++) {
    const annotation = normalize(r, list[i]), anchor = annotation.anchor;
    if (anchor.docId !== docId || anchor.surface !== surface) continue;
    const block = /** @type {Data | undefined} */ (mapLookup(blocks, anchor.target.blockId));
    const review = freeze({ annotation, location: locate(r, anchor, rev, block, fields) });
    if (annotation.kind === 'proposal' && annotation.status !== 'open') append(closed, review);
    else if (annotation.kind === 'proposal' && annotation.blocking) append(blockers, review);
    else append(informational, review);
  }
  return freeze({
    allowed: blockers.length === 0,
    blockers: freeze(blockers), informational: freeze(informational), closed: freeze(closed),
  });
}
