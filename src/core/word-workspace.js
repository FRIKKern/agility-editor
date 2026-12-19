import { acceptsFieldValue, fieldPath, isRecord, resolveBlockValue } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isPinned, readingOrder } from '../model/place.js';
import {
  applyFlowOp, clampFlowCursor, insertFlowBlock, mergeFlowBlocks, projectCanvasToDocFlow, splitFlowBlockAt,
} from './doc-flow.js';
import { getShellProfile, planShellSwitch } from './shell-profile.js';
import { copyOf, withCall } from './word-workspace-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('./doc-flow.js').Cursor} Cursor */
/** @typedef {import('./doc-flow.js').FlowOp} FlowOp */
/** @typedef {ReturnType<typeof projectCanvasToDocFlow>} Flow */
/** @typedef {{ frame?: string, doc?: DocValues, schema?: DocSchema }} Options */
/** @typedef {(string | number)[]} Path */
/** @typedef {{ fieldKey: string, path: Path | null, element?: Block }} FieldSite */

const PROFILE = getShellProfile('word-doc');
const PROSE = new Set(['heading', 'paragraph', 'text', 'rich-text', 'quote']);
const TEXT_SLOTS = ['heading', 'text', 'content'];
const INLINE_SLOTS = ['inline', 'runs', 'children', 'blocks'];

/** @param {Block} block @returns {unknown[]} */
function references(block) {
  const intent = isRecord(block.intent) ? block.intent.boundFieldRefs : undefined;
  return [block.boundFieldRefs, intent].flatMap((refs) => Array.isArray(refs) ? refs : []);
}

/** @param {unknown} node @param {Block} block @param {Path} [path] @returns {Generator<FieldSite>} */
function* fieldSites(node, block, path = []) {
  if (Array.isArray(node)) {
    for (const [index, child] of node.entries()) yield* fieldSites(child, block, [...path, index]);
  } else if (isRecord(node)) {
    if (isRecord(node.binding) && typeof node.binding.field === 'string' && fieldPath(node.binding.field)) {
      const type = typeof node.type === 'string' ? node.type : block.type;
      yield { fieldKey: node.binding.field, path, element: { ...node, type, id: block.id } };
    }
    for (const key of [...TEXT_SLOTS, ...INLINE_SLOTS]) {
      if (Object.hasOwn(node, key)) yield* fieldSites(node[key], block, [...path, key]);
    }
  }
}

/** @param {Block} block @param {DocValues} doc @param {Map<string, DocSchema['fields'][number]>} fields */
function fieldChips(block, doc, fields) {
  const sites = [...fieldSites(block, block)];
  const keys = new Set(sites.map(({ fieldKey }) => fieldKey));
  for (const ref of references(block)) {
    if (typeof ref !== 'string' || !fieldPath(ref) || keys.has(ref)) continue;
    keys.add(ref);
    sites.push({ fieldKey: ref, path: null });
  }
  return sites.map(({ fieldKey, path, element }) => {
    const live = resolveBlockValue({ id: block.id, type: block.type, binding: { field: fieldKey } }, doc);
    const field = fields.get(fieldKey);
    const hasValue = live !== undefined && (!field || acceptsFieldValue(field.type, live));
    const fallback = typeof element?.binding?.fallback === 'string' ? element.binding.fallback : undefined;
    const local = element && resolveBlockValue(element, {});
    return {
      kind: /** @type {const} */ ('field'), fieldKey, path, fallback,
      value: structuredClone(hasValue ? live : local),
    };
  });
}

/** @param {Section | Block} node */
const locked = (node) => node.readOnly === true || node.locked === true;

/** @param {Section} section @param {Block} block */
const editable = (section, block) =>
  PROFILE.allowedBlockKinds.includes(block.type) && !locked(section) && !locked(block);

/** Includes prose carriers the plain-text flow helpers cannot split. @param {Block} block */
function atomic(block) {
  return !PROSE.has(block.type) || block.binding != null || references(block).length > 0
    || INLINE_SLOTS.some((key) => block[key] != null)
    || TEXT_SLOTS.some((key) => block[key] != null && typeof block[key] !== 'string');
}

/** @param {Block} block @param {unknown} value */
function promotable(block, value) {
  if (block.binding !== undefined || references(block).length) return false;
  const contract = Object.hasOwn(BLOCK_CONTRACTS, block.type) ? BLOCK_CONTRACTS[block.type] : undefined;
  return (contract?.bindingModes.includes('text') && acceptsFieldValue('text', value))
    || (contract?.bindingModes.includes('rich') && acceptsFieldValue('portableDoc', block.content));
}

/** The caller may supply shared fields separately from the section. @param {Flow} flow @param {Options} opts */
function workspaceOf(flow, opts) {
  const { source, blocks, frame, places } = flow;
  const doc = opts.doc ?? (isRecord(source.fields) ? source.fields : {});
  const entries = opts.schema?.fields ?? (isRecord(source.schema) && Array.isArray(source.schema.fields)
    ? source.schema.fields : []);
  const fields = new Map(entries.map((field) => [field.name, field]));
  const rows = blocks.map((block) => {
    const { id, type } = block;
    const [top, , bottom] = places[id].area;
    /** @type {Area} */ const area = [top, 1, bottom, 2];
    const canEdit = editable(source, block);
    const chips = PROSE.has(type) ? fieldChips(block, doc, fields) : [];
    const primary = chips.find(({ path }) => path?.length === 0);
    const value = primary ? primary.value : structuredClone(resolveBlockValue(block, doc));
    const newField = canEdit && !chips.length && promotable(block, value)
      ? { kind: /** @type {const} */ ('new-field'), label: '+ New field', blockId: id } : null;
    return { block, area, editable: canEdit, atomic: !canEdit || atomic(block), value, chips, newField };
  });
  return { sectionId: source.id, profile: PROFILE, frame, cols: 1, readingOrder: readingOrder(flow), rows };
}

/**
 * Project one Universal Block section into a reading column. The Web frame supplies minimum row spans.
 * Chip paths are relative to the displayed block. A null path denotes a reference with no stored inline position.
 * @param {Section} section @param {Options} [options]
 */
export function planWordWorkspace(section, options = {}) {
  return withCall((call) => {
    const opts = /** @type {Options} */ (copyOf(call, options, 'options'));
    return workspaceFor(/** @type {Section} */ (copyOf(call, section, 'section')), opts);
  });
}

/** The workspace for a section and options already read as own data. @param {Section} section @param {Options} opts */
const workspaceFor = (section, opts) => workspaceOf(projectCanvasToDocFlow(section, opts), opts);

/**
 * Switch the view over the caller's current canonical section. Apply any planned edits before passing it here.
 * @param {Section} section @param {'page-builder' | 'word-doc'} to @param {Options} [options]
 */
export function planWordWorkspaceSwitch(section, to, options = {}) {
  return withCall((call) => {
    const doc = /** @type {Section} */ (copyOf(call, section, 'section'));
    const change = planShellSwitch(doc, to === 'word-doc' ? 'page-builder' : 'word-doc', to);
    const workspace = to === 'word-doc' ? workspaceFor(doc, /** @type {Options} */ (copyOf(call, options, 'options')))
      : null;
    return { ...change, doc: section, workspace };
  });
}

/**
 * Carry a flow edit into Web while preserving every surviving pinned placement. A new block uses Web's
 * existing unplaced-block rendering. The flow operation already prunes relations to a removed block.
 * @param {FlowOp} op @returns {FlowOp}
 */
function keepWebPins(op) {
  const frames = structuredClone(op.before.layout.frames);
  const live = new Set(readingOrder(op.after));
  for (const frame of Object.values(frames)) {
    if (isPinned(frame)) {
      for (const id of Object.keys(frame.places)) if (!live.has(id)) delete frame.places[id];
    }
  }
  return { ...op, after: { ...op.after, layout: { ...op.after.layout, frames } } };
}

/** @param {Flow} flow @param {number} index @param {Cursor | null | undefined} cursor */
function caretAt(flow, index, cursor) {
  const block = flow.blocks[index];
  if (!block) return clampFlowCursor(flow);
  return !editable(flow.source, block) || atomic(block)
    ? { blockId: block.id, offset: Math.trunc(cursor.offset) > 0 ? 1 : 0 }
    : clampFlowCursor(flow, cursor);
}

/**
 * Plan a key against the latest canonical section. Pass the single returned op to applyFlowOp or its history stack.
 * Carets use UTF-16 offsets for plain text and sides 0 and 1 for atomic blocks. Enter in an empty section starts it.
 * @param {Section} section @param {string} key @param {Cursor | null} cursor
 * @param {Options & { newId?: string }} [options]
 */
export function planWordWorkspaceKey(section, key, cursor, options = {}) {
  return withCall((call) => {
    const opts = /** @type {Options & { newId?: string }} */ (copyOf(call, options, 'options'));
    const doc = /** @type {Section} */ (copyOf(call, section, 'section'));
    return keyPlan(doc, key, opts, (blocks) => /** @type {Cursor | null} */ (blocks ? copyOf(call, cursor, 'cursor')
      : cursor !== null && typeof cursor === 'object' ? { __proto__: null } : cursor));
  });
}

/** @param {Section} section @param {string} key @param {Options & { newId?: string }} options
 * @param {(blocks: number) => Cursor | null} readCursor read once the flow stands, and only with blocks to look up, as
 * the caret always was; with none only its truth counts */
function keyPlan(section, key, options, readCursor) {
  const flow = projectCanvasToDocFlow(section, options), cursor = readCursor(flow.blocks.length);
  const index = flow.blocks.findIndex(({ id }) => id === cursor?.blockId);
  const at = caretAt(flow, index, cursor);
  const paragraph = { id: options.newId, type: 'paragraph', text: '' };
  const block = flow.blocks[index];
  let edit;
  if (!locked(section) && key === 'Enter') {
    if (!flow.blocks.length && !cursor) edit = insertFlowBlock(flow, 0, paragraph);
    else if (block) edit = editable(section, block) && !atomic(block)
      ? splitFlowBlockAt(flow, at, options.newId) : insertFlowBlock(flow, index + at.offset, paragraph);
  } else if (key === 'Backspace' && index > 0 && at.offset === 0) {
    const previous = flow.blocks[index - 1];
    if ([previous, block].every((entry) => editable(section, entry) && !atomic(entry))) {
      edit = mergeFlowBlocks(flow, at);
    }
  }
  if (!edit?.ops.length) return { workspace: workspaceOf(flow, options), cursor: at, ops: [] };
  const op = keepWebPins(edit.ops[0]);
  const next = applyFlowOp(flow.source, op).section;
  return { workspace: workspaceFor(next, options), cursor: edit.cursor, ops: [op] };
}
