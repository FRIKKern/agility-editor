// Review locations use UTF-16 offsets in logical block text. Ends are exclusive.
// Every input of a call is read through one reader (comment-anchors-read.js): each object once, as own data, with the
// built-ins taken at load, so a getter, a planted Object.prototype member or a replaced Array, String, Math or Map
// member decides nothing, and an unreadable input is refused by name. Lookups are records with no prototype.
import { fieldPath } from '../model/binding.js';
import { append, cut, isSafe, newRecord, put, rangeError, reader, typeError } from './comment-anchors-read.js';
import { inferEdit, locateQuote, spanFrom, spanOf, splitRange, survivingRange } from './comment-anchors-text.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {{ blocks: readonly Block[] }} Snapshot */
/** @typedef {{ start: number, end: number }} Range */
/** @typedef {Range & { blockId: string, quote: string, prefix: string, suffix: string }} Span */
/** @typedef {{ kind: 'block', blockId: string } | { kind: 'range', spans: readonly Span[] }} Location */
/** @typedef {Location & { field?: string }} Anchor */
/**
 * @typedef {{ id: string, anchor: Anchor, resolved?: boolean, orphaned?: 'block-missing' | 'range-missing' }} Comment
 */
/** @template {Comment} T @typedef {Omit<T, 'anchor' | 'orphaned'> & Pick<Comment, 'anchor' | 'orphaned'>} Moved */
/** @typedef {Range & { text: string }} TextEdit */
/** @typedef {Range & { shift: number }} KeptText */
/** @typedef {{ id: unknown, text: string, field: string | undefined }} Entry */
/** @typedef {ReadonlyMap<string, readonly string[]>} Lineage */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {import('./comment-anchors-read.js').Reader} Reader */
/** @typedef {import('./comment-anchors-read.js').Data} Data */

/** @param {Reader} r @param {unknown} block @returns {Entry} */
function describe(r, block) {
  const { id, type, heading, text, caption, content, label, binding } = r.record(block);
  const field = r.record(binding).field;
  const value = (type === 'heading' ? heading : undefined) ?? text ?? caption ?? content ?? label;
  return { id, text: r.plainText(value), field: fieldPath(field) ? /** @type {string} */ (field) : undefined };
}

/** Each block of a snapshot, sections' blocks included, by ID. @param {Reader} r @param {unknown} snapshot */
function indexBlocks(r, snapshot) {
  /** @type {Record<string, Entry>} */ const index = newRecord();
  /** @param {unknown} value @param {number} depth */
  function visit(value, depth) {
    const blocks = r.list(value);
    if (blocks === null) throw typeError('Comment snapshots need a list of blocks');
    if (depth > 512) throw rangeError('Comment snapshots nest deeper than 512 sections');
    for (let i = 0; i < blocks.length; i++) {
      r.spend(1);
      const block = r.record(blocks[i]), id = block.id;
      if (typeof id !== 'string' || !id || index[id] !== undefined)
        throw typeError('Comment targets need unique block IDs');
      put(index, id, describe(r, blocks[i]));
      if (block.type === 'section' && r.list(block.blocks) !== null) visit(block.blocks, depth + 1);
    }
  }
  visit(r.record(snapshot).blocks, 0);
  return index;
}

/** @param {Data} range @param {number} length */
function validRange({ start, end }, length) {
  return isSafe(start) && isSafe(end) && start >= 0 && start < end && end <= length;
}

/**
 * Create a block or nonempty range anchor. Use projected block data for live Document Field values.
 * @param {Block} block @param {Range} [range] @returns {Anchor}
 */
export function createCommentAnchor(block, range) {
  const r = reader(), entry = describe(r, block), { id, field } = entry;
  if (typeof id !== 'string' || !id) throw typeError('A comment target needs a block ID');
  if (range === undefined)
    return field === undefined ? { kind: 'block', blockId: id } : { kind: 'block', blockId: id, field };
  const bounds = r.data(range);
  if (bounds === null || !validRange(bounds, entry.text.length))
    throw rangeError('A comment range needs valid text offsets');
  const spans = [spanOf(entry, /** @type {number} */ (bounds.start), /** @type {number} */ (bounds.end))];
  return field === undefined ? { kind: 'range', spans } : { kind: 'range', spans, field };
}

/** The kept runs; caller `edits` are read and charged, an inferred one is this module's own and is not.
 * @param {Reader} r @param {string} before @param {string} after @param {readonly unknown[]} edits
 * @param {boolean} exact @returns {KeptText[]} */
function unchangedText(r, before, after, edits, exact) {
  /** @type {KeptText[]} */ const kept = [];
  let cursor = 0, shift = 0, output = '';
  for (let i = 0; i < edits.length; i++) {
    const { start, end, text } = exact ? r.record(edits[i]) : /** @type {TextEdit} */ (edits[i]);
    if (!isSafe(start) || !isSafe(end) || start < cursor || end < start
      || end > before.length || typeof text !== 'string') throw rangeError('Invalid comment text edit');
    append(kept, { start: cursor, end: start, shift });
    output += cut(before, cursor, start) + text;
    cursor = end;
    shift += text.length - (end - start);
  }
  append(kept, { start: cursor, end: before.length, shift });
  output += cut(before, cursor);
  if (output !== after) throw rangeError('Comment text edits must produce the destination text');
  return kept;
}

/** @param {Reader} r @param {Record<string, Entry>} index @param {unknown} id @param {unknown} lineage
 * @param {unknown} field @returns {Entry[]} */
function destinationBlocks(r, index, id, lineage, field) {
  const listed = r.mapValue(lineage, id), own = listed === undefined || listed === null;
  const ids = own ? [id] : r.list(listed);
  if (ids === null) throw typeError('Comment lineage needs a list of block IDs');
  /** @type {Record<string, true>} */ const seen = newRecord();
  /** @type {Entry[]} */ const targets = [];
  for (let i = 0; i < ids.length; i++) {
    if (!own) r.spend(1);
    const key = ids[i], block = typeof key === 'string' ? index[key] : undefined;
    if (block === undefined || seen[/** @type {string} */ (key)] || (field && block.field && block.field !== field))
      return [];
    put(seen, /** @type {string} */ (key), true);
    append(targets, block);
  }
  return targets;
}

/** @typedef {{ lineage?: Lineage, edits?: ReadonlyMap<string, readonly TextEdit[]> }} Changes */

/** Where one anchor lands in the target, or undefined when it is lost. @param {Reader} r @param {unknown} value
 * @param {Data} copied the comment's copy of the anchor
 * @param {{ source: Record<string, Entry>, target: Record<string, Entry>, lineage: unknown, edits: unknown,
 *   projection: boolean }} on @returns {Anchor | undefined} */
function move(r, value, copied, { source, target, lineage, edits, projection }) {
  const anchor = r.record(value), field = anchor.field, blockId = anchor.blockId;
  if (anchor.kind === 'block') {
    const targets = destinationBlocks(r, target, blockId, lineage, field);
    let block = targets.length > 0 ? targets[0] : undefined;
    for (let i = 0; i < targets.length; i++) if (targets[i].id === blockId) block = targets[i];
    if (block && typeof blockId === 'string' && source[blockId] !== undefined)
      return /** @type {Anchor} */ ({ ...copied, blockId: block.id });
    return;
  }
  const given = r.list(anchor.spans);
  if (given === null) return;
  /** @type {Span[]} */ const spans = [];
  for (let k = 0; k < given.length; k++) {
    r.spend(1);
    const span = r.record(given[k]), from = span.blockId;
    const original = typeof from === 'string' ? source[from]?.text : undefined;
    if (original === undefined || !validRange(span, original.length)
      || span.quote !== cut(original, /** @type {number} */ (span.start), /** @type {number} */ (span.end))) return;
    const targets = destinationBlocks(r, target, from, lineage, field);
    if (!targets.length) {
      if (projection) return;
      continue;
    }
    let text = '';
    for (let i = 0; i < targets.length; i++) text += targets[i].text;
    const at = spanFrom(span);
    let range;
    if (projection) {
      range = original === text ? at : locateQuote(at, text);
      if (!range) return;
    } else {
      const exact = r.mapValue(edits, from), exactEdits = exact == null ? null : r.list(exact);
      if (exact != null && exactEdits === null) throw rangeError('Invalid comment text edit');
      const splices = exactEdits ?? inferEdit(original, text);
      range = survivingRange(at, unchangedText(r, original, text, splices, exactEdits !== null));
      // An inferred splice can span several edits. Recover an intact quote within the changed run.
      if (!exactEdits && splices.length) {
        const edit = /** @type {TextEdit} */ (splices[0]);
        if (at.start < edit.end && at.end > edit.start) {
          const match = locateQuote(at, text, true);
          if (match && match.start >= edit.start && match.end <= edit.start + edit.text.length) range = match;
        }
      }
    }
    if (range) splitRange(range, targets, spans);
  }
  if (spans.length) return /** @type {Anchor} */ (/** @type {unknown} */ ({ ...copied, spans }));
}

/** @template {Comment} T
 * @param {Reader} r @param {readonly T[]} comments @param {Snapshot} before @param {Snapshot} after
 * @param {unknown} lineage @param {unknown} edits @param {boolean} projection @returns {Moved<T>[]}
 */
function transform(r, comments, before, after, lineage, edits, projection) {
  const list = r.list(comments);
  if (list === null) throw typeError('Comments need to be a list');
  const on = { source: indexBlocks(r, before), target: indexBlocks(r, after), lineage, edits, projection };
  /** @type {Moved<T>[]} */ const out = [];
  for (let i = 0; i < list.length; i++) {
    const comment = r.data(list[i]);
    if (comment === null) throw typeError('Each comment needs to be a record');
    const copy = /** @type {Moved<T>} */ (r.copy(list[i]));
    if (comment.orphaned) {
      append(out, copy);
      continue;
    }
    // The comment's own copy of its anchor, read only where the comment has one, so no inherited `anchor` is met.
    const copied = /** @type {Data} */ ('anchor' in comment ? copy.anchor : undefined);
    const anchor = move(r, comment.anchor, copied, on);
    append(out, anchor ? { ...copy, anchor }
      : { ...copy, orphaned: r.record(comment.anchor).kind === 'block' ? 'block-missing' : 'range-missing' });
  }
  return out;
}

/**
 * Rebase comments between accepted snapshots, preserving thread data, order, and last-known orphan anchors.
 * Snapshots use stable IDs and live logical text. Lineage lists ordered descendants for a split or new IDs for a move.
 * Their texts concatenate in lineage order. Missing lineage uses the original ID. An empty list records removal.
 * Exact edits are sorted, nonoverlapping splices in old offsets, keyed by source ID. Supply them for repeated text
 * or edits whose provenance matters. Otherwise a shared prefix and suffix infer one changed run.
 * @template {Comment} T
 * @param {readonly T[]} comments @param {Snapshot} before @param {Snapshot} after @param {Changes} [changes]
 * @returns {Moved<T>[]}
 */
export function reanchorComments(comments, before, after, changes) {
  const r = reader(), { lineage, edits } = r.record(changes);
  return transform(r, comments, before, after, lineage, edits, false);
}

/**
 * Project canonical comments onto logical output blocks, using stable IDs or explicit lineage into the output.
 * A range attaches where its exact quote survives. Surface tombstones preserve the source for another projection.
 * @template {Comment} T
 * @param {readonly T[]} comments @param {Snapshot} web @param {Surface} surface @param {Snapshot} output
 * @param {{ lineage?: Lineage }} [options] @returns {{ surface: Surface, comments: Moved<T>[] }}
 */
export function projectCommentAnchors(comments, web, surface, output, options) {
  if (surface !== 'web' && surface !== 'mail' && surface !== 'tui') throw rangeError('Unknown comment surface');
  const r = reader();
  return { surface, comments: transform(r, comments, web, output, r.record(options).lineage, undefined, true) };
}
