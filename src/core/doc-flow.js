// The flow view uses the canvas section's Universal Blocks in their authored reading order.
// Each call copies its arguments once, as own data, through one doc-flow-read.js reader shared by all of them, and
// works on those copies alone with built-ins taken at load. A getter, a setter, a planted prototype member, a hostile
// proxy, a lying list length or a callable in any argument is refused as an OpRefused with the argument's code:
// section, frame, flow, options, cursor, id, index or op. What a call returns is a fresh copy of plain data.

import { OpRefused } from '../ops/place.js';
import {
  apply, clamp, dup, guard, has, insidePair, isList, isRecord, keysOf, list, merged, out, own, push, put, record,
  same, seen, slice, spliced,
} from './doc-flow-data.js';
import { checkFlow, hasId, plan, toCanvas, toFlow } from './doc-flow-project.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ blockId: string, offset: number }} Cursor */
/** @typedef {{ source: Section, frame: string, cols: number, blocks: Block[], places: Record<string, Place> }} Flow */
/** @typedef {Pick<Section, 'blocks' | 'layout'>} Edit */
/** @typedef {{ op: 'edit-doc-flow', section: string, before: Edit, after: Edit }} FlowOp */
/** @typedef {{ state: Flow, cursor: Cursor | null, ops: FlowOp[] }} Plan */
/** @typedef {import('./doc-flow-project.js').FlowData} FlowData */

/**
 * Open a canvas section in flow. Full-width rows keep each block's minimum height in the selected frame.
 * The reference frame supplies heights for a derived frame. An unplaced block takes one row.
 * @param {Section} doc @param {{ frame?: string }} [opts] @returns {Flow}
 */
export function projectCanvasToDocFlow(doc, opts) {
  return /** @type {Flow} */ (guard((r) => out(toFlow(r.read(doc, 'section'), r.field(opts, 'frame', 'frame')))));
}

/**
 * Restore a section from flow. With the same block order the original placements survive a mode switch.
 * After a sequence edit, the active frame gets consecutive rows and keeps existing horizontal spans. Other
 * frames retain their placements for surviving blocks. Use reflow to write consecutive rows on demand.
 * @param {Flow} flow @param {Section} baseDoc @param {{ reflow?: boolean }} [opts] @returns {Section}
 */
export function projectDocFlowToCanvas(flow, baseDoc, opts) {
  return /** @type {Section} */ (guard((r) => {
    const read = r.read(flow, 'flow'), base = r.read(baseDoc, 'section');
    const reflow = r.field(opts, 'reflow', 'options');
    checkFlow(read);
    return out(toCanvas(read, base, reflow));
  }));
}

const TEXT_KEYS = ['heading', 'text', 'content'], BODY_KEYS = ['text', 'content'];
const JOIN_KEYS = { __proto__: null, id: true, type: true, align: true, level: true };
const TEXT_KEY = { __proto__: null, heading: true, text: true, content: true };
const TEXT_TYPES = { __proto__: null, heading: true, text: true, paragraph: true, quote: true, callout: true,
  'rich-text': true };

/** Bound fields and structured content occupy one indivisible cursor position. @param {unknown} block
 * @returns {string | undefined} */
function textOf(block) {
  const type = own(block, 'type'), refs = own(block, 'boundFieldRefs'), content = own(block, 'content');
  const bound = isList(refs) ? refs.length : refs;
  if (own(block, 'binding') != null || bound || !has(TEXT_TYPES, type)
    || (content != null && typeof content !== 'string')) return undefined;
  const keys = type === 'heading' ? TEXT_KEYS : BODY_KEYS;
  for (let i = 0; i < keys.length; i++) {
    const value = own(block, keys[i]);
    if (typeof value === 'string') return value;
  }
  return '';
}

/** @param {unknown} block @param {string} prior @param {string} value */
function textSlots(block, prior, value) {
  const slots = record();
  for (let i = 0; i < TEXT_KEYS.length; i++) if (own(block, TEXT_KEYS[i]) === prior) put(slots, TEXT_KEYS[i], value);
  if (!keysOf(slots).length) put(slots, own(block, 'type') === 'heading' ? 'heading' : 'text', value);
  return slots;
}

/** @param {FlowData} flow @param {unknown} id */
function indexOfId(flow, id) {
  const blocks = flow.blocks;
  for (let i = 0; i < blocks.length; i++) if (own(blocks[i], 'id') === id) return i;
  return -1;
}

/** @param {FlowData} flow @param {unknown} cursor */
function clampCursor(flow, cursor) {
  const blocks = flow.blocks, index = indexOfId(flow, own(cursor, 'blockId'));
  if (index < 0) return blocks.length ? { __proto__: null, blockId: own(blocks[0], 'id'), offset: 0 } : null;
  const block = blocks[index], value = textOf(block);
  let offset = clamp(own(cursor, 'offset'), value?.length ?? 1);
  if (offset && value !== undefined && insidePair(value, offset)) offset -= 1;
  return { __proto__: null, blockId: own(block, 'id'), offset };
}

/**
 * Clamp UTF-16 offsets, moving an offset inside a surrogate pair to its start.
 * Atomic blocks have offsets 0 and 1. A missing block uses the start of the first block.
 * @param {Flow} flow @param {Cursor} [cursor] @returns {Cursor | null}
 */
export function clampFlowCursor(flow, cursor) {
  return /** @type {Cursor | null} */ (guard((r) => {
    const read = r.read(flow, 'flow'), at = r.read(cursor, 'cursor');
    checkFlow(read);
    return out(clampCursor(read, at));
  }));
}

/** @param {FlowData} flow @param {unknown} block */
function checkNewBlock(flow, block) {
  const type = own(block, 'type');
  if (!hasId(block) || typeof type !== 'string' || !type || indexOfId(flow, own(block, 'id')) >= 0) {
    throw new OpRefused('id', 'a new block needs a type and an unused id');
  }
}

/** @param {FlowData} flow @param {unknown} index @param {unknown} block */
function insert(flow, index, block) {
  checkNewBlock(flow, block);
  const blocks = flow.blocks;
  const next = spliced(blocks, clamp(index, blocks.length), 0, [dup(block)]);
  return plan(flow, { __proto__: null, blockId: own(block, 'id'), offset: 0 }, next);
}

/** Runs one flow edit on copies of its flow and arguments. @param {unknown} flow @param {unknown[]} args
 * @param {string[]} codes @param {(flow: FlowData, ...args: never[]) => unknown} run @returns {Plan} */
function edit(flow, args, codes, run) {
  return /** @type {Plan} */ (guard((r) => {
    const read = r.read(flow, 'flow'), copies = list();
    push(copies, read);
    for (let i = 0; i < args.length; i++) push(copies, r.read(args[i], codes[i]));
    checkFlow(read);
    return out(apply(run, undefined, copies));
  }));
}

/** Insert at a clamped zero-based index and place the cursor at the start. @param {Flow} flow @param {number} index
 * @param {Block} block @returns {Plan} */
export const insertFlowBlock = (flow, index, block) => edit(flow, [index, block], ['index', 'id'], insert);

/** @param {FlowData} flow @param {unknown} cursor @param {unknown} newId */
function split(flow, cursor, newId) {
  const at = clampCursor(flow, cursor), index = indexOfId(flow, own(cursor, 'blockId'));
  if (index < 0) return plan(flow, at);
  const blocks = flow.blocks, block = blocks[index], text = textOf(block);
  if (text === undefined) {
    return insert(flow, index + at.offset, { __proto__: null, id: newId, type: 'paragraph', text: '' });
  }
  const offset = at.offset, level = own(block, 'level'), align = own(block, 'align');
  const left = merged(block, textSlots(block, text, slice(text, 0, offset)));
  const right = { __proto__: null, id: newId, type: own(block, 'type') };
  if (level !== undefined) put(right, 'level', level);
  if (align !== undefined) put(right, 'align', align);
  const rest = textSlots(block, text, slice(text, offset)), keys = keysOf(rest);
  for (let i = 0; i < keys.length; i++) put(right, keys[i], own(rest, keys[i]));
  checkNewBlock(flow, right);
  return plan(flow, { __proto__: null, blockId: newId, offset: 0 }, spliced(blocks, index, 1, [left, right]));
}

/**
 * Enter splits plain text. An atomic block gets an empty paragraph at the requested boundary.
 * @param {Flow} flow @param {Cursor} cursor @param {string} newId @returns {Plan}
 */
export const splitFlowBlockAt = (flow, cursor, newId) => edit(flow, [cursor, newId], ['cursor', 'id'], split);

/** Whether a block has no more than its words, `text`, and what the one it is joined to has of its own.
 * @param {unknown} block @param {string} text */
export function canJoinRight(block, text) {
  const keys = keysOf(block);
  for (let i = 0; i < keys.length; i++) {
    const value = own(block, keys[i]);
    if (!has(JOIN_KEYS, keys[i]) && !(has(TEXT_KEY, keys[i]) && (value == null || value === text))) return false;
  }
  return true;
}

/** @param {FlowData} flow @param {unknown} cursor */
function merge(flow, cursor) {
  const at = clampCursor(flow, cursor), index = indexOfId(flow, own(cursor, 'blockId'));
  if (index < 1 || at.offset !== 0) return plan(flow, at);
  const blocks = flow.blocks, left = blocks[index - 1], right = blocks[index];
  const start = textOf(left), end = textOf(right);
  if (start === undefined || end === undefined || !canJoinRight(right, end)) return plan(flow, at);
  const joined = merged(left, textSlots(left, start, start + end));
  const next = spliced(blocks, index - 1, 2, [joined]), state = /** @type {FlowData} */ (merged(flow));
  put(state, 'blocks', next);
  return plan(flow, clampCursor(state, { __proto__: null, blockId: own(left, 'id'), offset: start.length }), next);
}

/**
 * Backspace at the start of plain text joins it to the previous plain-text block. A block carrying other content or
 * a binding stays in the flow. The caret lands at the join.
 * @param {Flow} flow @param {Cursor} cursor @returns {Plan}
 */
export const mergeFlowBlocks = (flow, cursor) => edit(flow, [cursor], ['cursor'], merge);

/** @param {FlowData} flow @param {unknown} id @param {unknown} index */
function move(flow, id, index) {
  const blocks = flow.blocks, from = indexOfId(flow, id), to = clamp(index, blocks.length - 1);
  const cursor = clampCursor(flow, { __proto__: null, blockId: id, offset: 0 });
  if (from < 0 || from === to) return plan(flow, cursor);
  return plan(flow, cursor, spliced(spliced(blocks, from, 1, []), to, 0, [blocks[from]]));
}

/** Move a block to a clamped final index. @param {Flow} flow @param {string} id @param {number} index
 * @returns {Plan} */
export const moveFlowBlock = (flow, id, index) => edit(flow, [id, index], ['id', 'index'], move);

/**
 * Apply a local plan or its inverse via createStack({ apply: applyFlowOp }). Refuse a stale block or layout change.
 * Keep current section metadata, including document fields, through application, undo and redo.
 * @param {Section} section @param {FlowOp} op @returns {{ section: Section, inverse: FlowOp }}
 */
export function applyFlowOp(section, op) {
  return /** @type {{ section: Section, inverse: FlowOp }} */ (guard((r) => {
    const doc = r.read(section, 'section'), change = r.read(op, 'op');
    if (!isRecord(doc)) throw new OpRefused('section', 'a section is a record');
    if (own(change, 'op') !== 'edit-doc-flow' || own(change, 'section') !== own(doc, 'id')) {
      throw new OpRefused('op', 'expected a local flow edit for this section');
    }
    const before = own(change, 'before'), after = own(change, 'after');
    const current = { __proto__: null, blocks: own(doc, 'blocks'), layout: own(doc, 'layout') };
    if (!same(current, before, r, 'op', seen())) throw new OpRefused('stale', 'the blocks or layout have changed');
    const next = merged(doc);
    put(next, 'blocks', dup(own(after, 'blocks')));
    put(next, 'layout', dup(own(after, 'layout')));
    const inverse = merged(change);
    put(inverse, 'before', dup(after));
    put(inverse, 'after', dup(before));
    return out({ __proto__: null, section: next, inverse });
  }));
}
