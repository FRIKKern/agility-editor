import { fieldPath, isRecord } from '../model/binding.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @typedef {{ op: 'set-block-binding', section?: string, id: string } & FieldBinding} SetBlockBinding */
/** @typedef {{ op: 'clear-block-binding', section?: string, id: string }} ClearBlockBinding */
/** @typedef {SetBlockBinding | ClearBlockBinding} BlockBindingOp */

const MODES = new Set(['text', 'rich', 'media', 'link', 'value']);
const SLOTS = new Set(['field', 'mode', 'fallback']);

/**
 * The host-local binding verbs. They are not seam 2 verbs and not core/session.js's `bind-field`/`unbind-field`:
 * those check the field against the document schema and, on unbind, write the bound value into the block. A host
 * without document values (the standalone page) only sets or clears the block's binding slot, so the verbs say so.
 * @param {unknown} op @returns {op is BlockBindingOp}
 */
export function isBlockBindingOp(op) {
  return isRecord(op) && (op.op === 'set-block-binding' || op.op === 'clear-block-binding');
}

/** The binding slots a block keeps, checked for shape.
 * @param {{ field?: unknown, mode?: unknown, fallback?: unknown }} source @returns {FieldBinding}
 */
function bindingOf({ field, mode, fallback }) {
  if (!fieldPath(field)) throw new OpRefused('binding-path', 'a binding needs a safe field path');
  if (mode !== undefined && !MODES.has(/** @type {string} */ (mode)))
    throw new OpRefused('binding-type', 'the binding mode is not one of text, rich, media, link or value');
  if (fallback !== undefined && typeof fallback !== 'string')
    throw new OpRefused('binding-fallback', 'the binding fallback must be a string');
  return /** @type {FieldBinding} */ ({ field, ...(mode !== undefined && { mode }),
    ...(fallback !== undefined && { fallback }) });
}

/** A block's stored binding, refused unless it is exactly `{ field, mode?, fallback? }`. @param {unknown} prior */
function storedBinding(prior) {
  if (!isRecord(prior) || Object.keys(prior).some((key) => !SLOTS.has(key)))
    throw new OpRefused('binding', 'the block binding holds only field, mode and fallback');
  return bindingOf(prior);
}

/**
 * Sets or clears one block's document field binding. Pure, and the inverse is plain data, so the editor's history
 * can store, clone and replay it like any other op. Only the binding's shape is checked here: whether the field
 * exists and fits the block is the host's call, since the host owns the document's fields.
 * @param {Section} section @param {BlockBindingOp} op @returns {{ section: Section, inverse: BlockBindingOp }}
 */
export function applyBlockBinding(section, op) {
  if (!isBlockBindingOp(op)) throw new OpRefused('op', 'expected a set-block-binding or clear-block-binding op');
  if (op.section !== undefined && op.section !== section?.id)
    throw new OpRefused('section', `the op is for section ${op.section}, not ${section?.id}`);
  const blocks = Array.isArray(section?.blocks) ? section.blocks : [];
  const index = blocks.findIndex((block) => block?.id === op.id);
  if (typeof op.id !== 'string' || index === -1)
    throw new OpRefused('block', 'the binding op needs an existing block');
  const { binding: stored, ...rest } = blocks[index];
  const prior = stored === undefined ? undefined : storedBinding(stored);
  /** @type {Section['blocks'][number]} */ let next = rest;
  if (op.op === 'set-block-binding') next = { ...rest, binding: bindingOf(op) };
  else if (prior === undefined) throw new OpRefused('binding', 'the block has no binding');

  const at = { ...(op.section !== undefined && { section: op.section }), id: op.id };
  /** @type {BlockBindingOp} */
  const inverse = prior === undefined ? { op: 'clear-block-binding', ...at }
    : { op: 'set-block-binding', ...at, ...prior };
  return { section: { ...section, blocks: blocks.map((block, i) => i === index ? next : block) }, inverse };
}
