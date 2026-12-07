// Review locations use UTF-16 offsets in logical block text. Ends are exclusive.
import { fieldPath, isRecord } from '../model/binding.js';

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
/** @typedef {{ id: string, text: string, field?: string }} Entry */
/** @typedef {ReadonlyMap<string, readonly string[]>} Lineage */
/** @typedef {'web' | 'mail' | 'tui'} Surface */

const CONTEXT = 24;

/** @param {unknown} value @returns {string} */
function plainText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(plainText).join('');
  if (!isRecord(value)) return '';
  if (Array.isArray(value.blocks)) return value.blocks.map(plainText).join('\n');
  return plainText(value.text ?? value.content);
}

/** @param {Block} block @returns {Entry} */
function describe(block) {
  const { id, type, heading, text, caption, content, label, binding } = block;
  const field = binding?.field;
  const value = (type === 'heading' ? heading : undefined) ?? text ?? caption ?? content ?? label;
  return { id, text: plainText(value), ...(fieldPath(field) && { field }) };
}

/** @param {Snapshot} snapshot */
function indexBlocks(snapshot) {
  /** @type {Map<string, Entry>} */ const index = new Map();

  /** @param {readonly Block[]} blocks */
  function visit(blocks) {
    for (const block of blocks) {
      if (typeof block.id !== 'string' || !block.id || index.has(block.id))
        throw new TypeError('Comment targets need unique block IDs');
      index.set(block.id, describe(block));
      if (block.type === 'section' && Array.isArray(block.blocks)) visit(block.blocks);
    }
  }

  visit(snapshot.blocks);
  return index;
}

/** @param {Range} range @param {number} length */
function validRange({ start, end }, length) {
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start < end && end <= length;
}

/** @param {Entry} entry @param {Range} range @returns {Span} */
function spanOf({ id, text }, { start, end }) {
  return {
    blockId: id, start, end, quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT), start), suffix: text.slice(end, end + CONTEXT),
  };
}

/**
 * Create a block or nonempty range anchor. Use projected block data for live Document Field values.
 * @param {Block} block @param {Range} [range] @returns {Anchor}
 */
export function createCommentAnchor(block, range) {
  const entry = describe(block);
  if (typeof entry.id !== 'string' || !entry.id) throw new TypeError('A comment target needs a block ID');
  const field = entry.field === undefined ? {} : { field: entry.field };
  if (range === undefined) return { kind: 'block', blockId: entry.id, ...field };
  if (!validRange(range, entry.text.length)) throw new RangeError('A comment range needs valid text offsets');
  return { kind: 'range', spans: [spanOf(entry, range)], ...field };
}

/** @param {string} a @param {string} b */
function commonStart(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** @param {string} a @param {string} b @param {number} limit */
function commonEnd(a, b, limit) {
  let i = 0;
  while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/** @param {string} before @param {string} after @returns {TextEdit[]} */
function inferEdit(before, after) {
  const start = commonStart(before, after);
  if (start === before.length && start === after.length) return [];
  const tail = commonEnd(before, after, Math.min(before.length, after.length) - start);
  return [{ start, end: before.length - tail, text: after.slice(start, after.length - tail) }];
}

/** @param {string} before @param {string} after @param {readonly TextEdit[]} edits @returns {KeptText[]} */
function unchangedText(before, after, edits) {
  const kept = [], output = [];
  let cursor = 0, shift = 0;
  for (const { start, end, text } of edits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < cursor || end < start
      || end > before.length || typeof text !== 'string') throw new RangeError('Invalid comment text edit');
    kept.push({ start: cursor, end: start, shift });
    output.push(before.slice(cursor, start), text);
    cursor = end;
    shift += text.length - (end - start);
  }
  kept.push({ start: cursor, end: before.length, shift });
  output.push(before.slice(cursor));
  if (output.join('') !== after) throw new RangeError('Comment text edits must produce the destination text');
  return kept;
}

/** @param {Span} span @param {KeptText[]} kept @returns {Range | undefined} */
function survivingRange(span, kept) {
  let first, last;
  for (const part of kept) {
    const start = Math.max(span.start, part.start), end = Math.min(span.end, part.end);
    if (start >= end) continue;
    first ??= start + part.shift;
    last = end + part.shift;
  }
  if (first !== undefined) return { start: first, end: last };
}

/** Exact quotes rank by matching adjacent context. An equal best score is ambiguous.
 * @param {Span} span @param {string} text @returns {Range | undefined}
 */
function locateQuote({ quote, prefix, suffix }, text) {
  let best, bestScore = -1;
  for (let start = text.indexOf(quote); start !== -1; start = text.indexOf(quote, start + 1)) {
    const end = start + quote.length;
    const head = text.slice(Math.max(0, start - prefix.length), start);
    const score = commonEnd(prefix, head, head.length) + commonStart(suffix, text.slice(end, end + suffix.length));
    if (score > bestScore) {
      best = { start, end };
      bestScore = score;
    } else if (score === bestScore) {
      best = undefined;
    }
  }
  return best;
}

/** @param {Range} range @param {Entry[]} targets */
function splitRange(range, targets) {
  let offset = 0;
  /** @type {Span[]} */ const spans = [];
  for (const block of targets) {
    const start = Math.max(0, range.start - offset);
    const end = Math.min(block.text.length, range.end - offset);
    if (start < end) spans.push(spanOf(block, { start, end }));
    offset += block.text.length;
  }
  return spans;
}

/** @param {Map<string, Entry>} index @param {string} id @param {Lineage} lineage @param {string} field */
function destinationBlocks(index, id, lineage, field) {
  const ids = lineage?.get(id) ?? [id];
  const targets = ids.map((key) => index.get(key));
  if (new Set(ids).size !== ids.length
    || targets.some((block) => !block || (field && block.field && block.field !== field))) return [];
  return targets;
}

/** @typedef {{ lineage?: Lineage, edits?: ReadonlyMap<string, readonly TextEdit[]> }} Changes */

/** @template {Comment} T
 * @param {readonly T[]} comments @param {Snapshot} before @param {Snapshot} after
 * @param {Changes} changes @param {boolean} projection @returns {Moved<T>[]}
 */
function transform(comments, before, after, { lineage, edits }, projection) {
  const source = indexBlocks(before), target = indexBlocks(after);

  /** @param {Anchor} anchor @returns {Anchor | undefined} */
  function move(anchor) {
    const { field } = anchor;
    if (anchor.kind === 'block') {
      const targets = destinationBlocks(target, anchor.blockId, lineage, field);
      const block = targets.find(({ id }) => id === anchor.blockId) ?? targets[0];
      if (block && source.has(anchor.blockId)) return { ...anchor, blockId: block.id };
      return;
    }

    /** @type {Span[]} */ const spans = [];
    for (const span of anchor.spans) {
      const original = source.get(span.blockId)?.text;
      if (original === undefined || !validRange(span, original.length)
        || span.quote !== original.slice(span.start, span.end)) return;
      const targets = destinationBlocks(target, span.blockId, lineage, field);
      if (!targets.length) {
        if (projection) return;
        continue;
      }

      const text = targets.map((block) => block.text).join('');
      const exactEdits = edits?.get(span.blockId);
      let range;
      if (projection) {
        range = original === text ? span : locateQuote(span, text);
        if (!range) return;
      } else {
        const splices = exactEdits ?? inferEdit(original, text);
        range = survivingRange(span, unchangedText(original, text, splices));
        // An inferred splice can span several edits. Recover an intact quote within the changed run.
        if (!exactEdits && splices.length) {
          const [edit] = splices;
          if (span.start < edit.end && span.end > edit.start) {
            const match = locateQuote(span, text);
            if (match && match.start >= edit.start && match.end <= edit.start + edit.text.length) range = match;
          }
        }
      }
      if (range) spans.push(...splitRange(range, targets));
    }
    if (spans.length) return { ...anchor, spans };
  }

  return comments.map((comment) => {
    const copy = structuredClone(comment);
    if (copy.orphaned) return copy;
    const anchor = move(copy.anchor);
    if (anchor) return { ...copy, anchor };
    return { ...copy, orphaned: copy.anchor.kind === 'block' ? 'block-missing' : 'range-missing' };
  });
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
export function reanchorComments(comments, before, after, changes = {}) {
  return transform(comments, before, after, changes, false);
}

/**
 * Project canonical comments onto logical output blocks, using stable IDs or explicit lineage into the output.
 * A range attaches where its exact quote survives. Surface tombstones preserve the source for another projection.
 * @template {Comment} T
 * @param {readonly T[]} comments @param {Snapshot} web @param {Surface} surface @param {Snapshot} output
 * @param {{ lineage?: Lineage }} [options] @returns {{ surface: Surface, comments: Moved<T>[] }}
 */
export function projectCommentAnchors(comments, web, surface, output, options = {}) {
  if (surface !== 'web' && surface !== 'mail' && surface !== 'tui') throw new RangeError('Unknown comment surface');
  return { surface, comments: transform(comments, web, output, options, true) };
}
