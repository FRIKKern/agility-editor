// The flow view uses the canvas section's Universal Blocks in their authored reading order.

import { validateSection } from '../model/place.js';
import { OpRefused } from '../ops/place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ blockId: string, offset: number }} Cursor */
/** @typedef {{ source: Section, frame: string, cols: number, blocks: Block[], places: Record<string, Place> }} Flow */
/** @typedef {Pick<Section, 'blocks' | 'layout'>} Edit */
/** @typedef {{ op: 'edit-doc-flow', section: string, before: Edit, after: Edit }} FlowOp */

/** @template T @param {Record<string, T>} entries @param {string} key @returns {T | undefined} */
const own = (entries, key) => entries && Object.hasOwn(entries, key) ? entries[key] : undefined;

/** @param {Block} block */
const hasId = (block) => typeof block?.id === 'string' && block.id.length > 0;

/** @param {Block[]} blocks @param {number} cols @param {Record<string, Place>} places */
function stackPlaces(blocks, cols, places) {
  let row = 1;
  return Object.fromEntries(blocks.map(({ id }) => {
    const area = own(places, id)?.area;
    const end = row + (area ? area[2] - area[0] : 1);
    /** @type {Place} */ const place = { area: [row, 1, end, cols + 1] };
    row = end;
    return [id, place];
  }));
}

/**
 * Open a canvas section in flow. Full-width rows keep each block's minimum height in the selected frame.
 * The reference frame supplies heights for a derived frame. An unplaced block takes one row.
 * @param {Section} doc @param {{ frame?: string }} [opts] @returns {Flow}
 */
export function projectCanvasToDocFlow(doc, { frame } = {}) {
  const input = doc?.blocks;
  if (!Array.isArray(input) || !input.every(hasId) || new Set(input.map(({ id }) => id)).size !== input.length) {
    throw new OpRefused('id', 'flow needs a list of blocks with unique ids');
  }
  const findings = validateSection(doc);
  if (findings.length) throw new OpRefused('section', findings[0].message, findings);
  const source = structuredClone(doc);
  const blocks = structuredClone(source.blocks);
  const frames = source.layout.frames;
  const ref = Object.keys(frames).find((name) => frames[name].ref);
  const active = frame ?? ref;
  const selected = own(frames, active);
  if (!selected) throw new OpRefused('frame', 'the requested frame is absent');
  const places = stackPlaces(blocks, selected.cols, selected.places ?? frames[ref].places);
  return { source, frame: active, cols: selected.cols, blocks, places };
}

/** @param {Frame} frame @param {Flow} flow */
function reflowFrame(frame, flow) {
  return Object.fromEntries(flow.blocks.map(({ id }) => {
    const prior = own(frame.places, id);
    const [top, , bottom, right] = flow.places[id].area;
    /** @type {Place} */ const place = {
      ...prior, area: [top, prior?.area[1] ?? 1, bottom, prior?.area[3] ?? right],
    };
    return [id, place];
  }));
}

/**
 * Restore a section from flow. With the same block order the original placements survive a mode switch.
 * After a sequence edit, the active frame gets consecutive rows and keeps existing horizontal spans. Other
 * frames retain their placements for surviving blocks. Use reflow to write consecutive rows on demand.
 * @param {Flow} flow @param {Section} baseDoc @param {{ reflow?: boolean }} [opts] @returns {Section}
 */
export function projectDocFlowToCanvas(flow, baseDoc, { reflow = false } = {}) {
  if (baseDoc.id !== flow.source.id) throw new OpRefused('section', 'flow belongs to a different section');
  const frame = own(baseDoc.layout.frames, flow.frame);
  if (frame?.cols !== flow.cols) throw new OpRefused('frame', 'the canvas frame changed while flow was open');

  const next = structuredClone(baseDoc);
  next.blocks = structuredClone(flow.blocks);
  const ids = new Set(flow.blocks.map(({ id }) => id));
  const orderChanged = baseDoc.blocks.length !== flow.blocks.length
    || baseDoc.blocks.some(({ id }, index) => id !== flow.blocks[index].id);
  if (orderChanged || reflow) next.layout.frames[flow.frame].places = reflowFrame(next.layout.frames[flow.frame], flow);
  if (orderChanged) {
    for (const target of Object.values(next.layout.frames)) {
      for (const id of Object.keys(target.places ?? {})) if (!ids.has(id)) delete target.places[id];
    }
    next.layout.relations = next.layout.relations.filter((relation) => {
      if (relation.rel === 'lead') return ids.has(relation.block);
      relation.blocks = relation.blocks.filter((id) => ids.has(id));
      return relation.blocks.length >= 2;
    });
  }
  return next;
}

const TEXT_KEYS = ['heading', 'text', 'content'];
const TEXT_TYPES = new Set(['heading', 'text', 'paragraph', 'quote', 'callout', 'rich-text']);

/** Bound fields and structured content occupy one indivisible cursor position. @param {Block} block */
function textOf(block) {
  const { binding, boundFieldRefs, content } = block;
  const refs = Array.isArray(boundFieldRefs) ? boundFieldRefs.length : boundFieldRefs;
  if (binding != null || refs || !TEXT_TYPES.has(block.type) || (content != null && typeof content !== 'string')) {
    return;
  }
  const keys = block.type === 'heading' ? TEXT_KEYS : TEXT_KEYS.slice(1);
  return keys.map((key) => block[key]).find((value) => typeof value === 'string') ?? '';
}

/** @param {Block} block @param {string} prior @param {string} value */
function textSlots(block, prior, value) {
  const entries = TEXT_KEYS.filter((key) => block[key] === prior).map((key) => [key, value]);
  if (!entries.length) entries.push([block.type === 'heading' ? 'heading' : 'text', value]);
  return Object.fromEntries(entries);
}

/** @param {number} value @param {number} max */
const clamp = (value, max) => Math.min(max, Math.max(0, Math.trunc(value) || 0));

/**
 * Clamp UTF-16 offsets, moving an offset inside a surrogate pair to its start.
 * Atomic blocks have offsets 0 and 1. A missing block uses the start of the first block.
 * @param {Flow} flow @param {Cursor} [cursor] @returns {Cursor | null}
 */
export function clampFlowCursor(flow, cursor) {
  const block = flow.blocks.find(({ id }) => id === cursor?.blockId);
  if (!block) return flow.blocks.length ? { blockId: flow.blocks[0].id, offset: 0 } : null;
  const value = textOf(block);
  let offset = clamp(cursor.offset, value?.length ?? 1);
  if (offset && /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(value?.slice(offset - 1, offset + 1) ?? '')) offset -= 1;
  return { blockId: block.id, offset };
}

/** @param {Section} section @returns {Edit} */
const editOf = ({ blocks, layout }) => ({ blocks, layout });

/** Flow edits leave the input intact and return one local op for the history stack. */
function plan(/** @type {Flow} */ flow, /** @type {Cursor | null} */ cursor, blocks = flow.blocks) {
  /** @type {FlowOp[]} */ const ops = [];
  if (blocks === flow.blocks) return { state: flow, cursor, ops };
  const state = { ...flow, blocks, places: stackPlaces(blocks, flow.cols, flow.places) };
  const before = editOf(projectDocFlowToCanvas(flow, flow.source));
  const after = editOf(projectDocFlowToCanvas(state, flow.source));
  ops.push({ op: 'edit-doc-flow', section: flow.source.id, before, after });
  return { state, cursor, ops };
}

/** @param {Flow} flow @param {Block} block */
function checkNewBlock(flow, block) {
  if (!hasId(block) || typeof block.type !== 'string' || !block.type || flow.blocks.some(({ id }) => id === block.id)) {
    throw new OpRefused('id', 'a new block needs a type and an unused id');
  }
}

/** Insert at a clamped zero-based index and place the cursor at the start. @param {Flow} flow @param {Block} block */
export function insertFlowBlock(flow, /** @type {number} */ index, block) {
  checkNewBlock(flow, block);
  const blocks = flow.blocks.toSpliced(clamp(index, flow.blocks.length), 0, structuredClone(block));
  return plan(flow, { blockId: block.id, offset: 0 }, blocks);
}

/**
 * Enter splits plain text. An atomic block gets an empty paragraph at the requested boundary.
 * @param {Flow} flow @param {Cursor} cursor @param {string} newId
 */
export function splitFlowBlockAt(flow, cursor, newId) {
  const at = clampFlowCursor(flow, cursor);
  const index = flow.blocks.findIndex(({ id }) => id === cursor?.blockId);
  if (index < 0) return plan(flow, at);
  const block = flow.blocks[index];
  const text = textOf(block);
  if (text === undefined) {
    return insertFlowBlock(flow, index + at.offset, { id: newId, type: 'paragraph', text: '' });
  }
  const { offset } = at;
  const { type, level, align } = block;
  const left = { ...block, ...textSlots(block, text, text.slice(0, offset)) };
  const right = {
    id: newId, type, ...(level !== undefined && { level }), ...(align !== undefined && { align }),
    ...textSlots(block, text, text.slice(offset)),
  };
  checkNewBlock(flow, right);
  return plan(flow, { blockId: newId, offset: 0 }, flow.blocks.toSpliced(index, 1, left, right));
}

/** @param {Block} block @param {string} text */
function canJoinRight(block, text) {
  return Object.keys(block).every((key) => ['id', 'type', 'align', 'level'].includes(key)
    || (TEXT_KEYS.includes(key) && (block[key] == null || block[key] === text)));
}

/**
 * Backspace at the start of plain text joins it to the previous plain-text block. A block carrying other content or
 * a binding stays in the flow. The caret lands at the join.
 * @param {Flow} flow @param {Cursor} cursor
 */
export function mergeFlowBlocks(flow, cursor) {
  const at = clampFlowCursor(flow, cursor);
  const index = flow.blocks.findIndex(({ id }) => id === cursor?.blockId);
  if (index < 1 || at.offset !== 0) return plan(flow, at);
  const left = flow.blocks[index - 1], right = flow.blocks[index];
  const start = textOf(left), end = textOf(right);
  if (start === undefined || end === undefined || !canJoinRight(right, end)) return plan(flow, at);
  const joined = { ...left, ...textSlots(left, start, start + end) };
  const blocks = flow.blocks.toSpliced(index - 1, 2, joined);
  return plan(flow, clampFlowCursor({ ...flow, blocks }, { blockId: left.id, offset: start.length }), blocks);
}

/** Move a block to a clamped final index. @param {Flow} flow @param {string} id @param {number} index */
export function moveFlowBlock(flow, id, index) {
  const from = flow.blocks.findIndex((block) => block.id === id);
  const to = clamp(index, flow.blocks.length - 1);
  const cursor = clampFlowCursor(flow, { blockId: id, offset: 0 });
  if (from < 0 || from === to) return plan(flow, cursor);
  const blocks = flow.blocks.toSpliced(from, 1).toSpliced(to, 0, flow.blocks[from]);
  return plan(flow, cursor, blocks);
}

/** Compare stored data independently of object key order. @param {unknown} a @param {unknown} b */
function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

/**
 * Apply a local plan or its inverse via createStack({ apply: applyFlowOp }). Refuse a stale block or layout change.
 * Keep current section metadata, including document fields, through application, undo and redo.
 * @param {Section} section @param {FlowOp} op @returns {{ section: Section, inverse: FlowOp }}
 */
export function applyFlowOp(section, op) {
  if (op?.op !== 'edit-doc-flow' || op.section !== section.id) {
    throw new OpRefused('op', 'expected a local flow edit for this section');
  }
  if (!same(editOf(section), op.before)) throw new OpRefused('stale', 'the blocks or layout have changed');
  const { blocks, layout } = structuredClone(op.after);
  return {
    section: { ...section, blocks, layout },
    inverse: { ...op, before: structuredClone(op.after), after: structuredClone(op.before) },
  };
}
