import { acceptsFieldValue, fieldPath, projectBlock, resolveBlockValue } from '../model/binding.js';
import { applyBindingOp } from '../ops/binding.js';
import { availableFieldName, bindingSlot, fieldSlug } from './field-suggest.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {NonNullable<Binding['mode']>} Mode */
/** @typedef {import('../model/binding.js').FieldSchema} Field */
/** @typedef {import('../ops/binding.js').BindingState} BindingState */
/** @typedef {import('../ops/binding.js').BindingOp} BindingOp */
/** @typedef {ReturnType<typeof applyBindingOp>['inverse']} Inverse */

/** @typedef {{ kind: 'field', field: Field, mode: Mode } | { kind: 'new', label: string, field: Field }} Candidate */
/** @typedef {{ kind: 'field', name: string } | { kind: 'new' | 'detach' }} Selection */
/** @typedef {{ type: 'open', id: string } | { type: 'select', selection: Selection | null } |
 *   { type: 'refresh' | 'close' }} PickerAction */
/** @typedef {{ id: string, selection: Selection | null }} Cursor */
/** @typedef {{ block: Block, value: unknown, source: 'field' | 'fallback' | 'local', issue: 'binding-value' | null }}
 *   Preview */

/** @param {Field} field @param {string} label @param {string[]} hints */
function affinity(field, label, hints) {
  const leaf = fieldSlug(field.name.split('.').at(-1));
  const title = typeof field.title === 'string' ? fieldSlug(field.title) : '';
  if (label && (label === leaf || label === title || label === fieldSlug(field.name))) return 2;
  const words = [...leaf.split('_'), ...title.split('_')];
  return hints.some((hint) => words.includes(hint)) ? 1 : 0;
}

/** @param {BindingState} state @param {Block} block @returns {Candidate[]} */
function candidates(state, block) {
  const slot = bindingSlot(block);
  if (!slot) return [];
  const { types, hints } = slot;
  const label = typeof block.label === 'string' ? block.label.trim() : '';
  const key = fieldSlug(label);
  const seen = new Set();
  const rows = state.schema.fields.flatMap((field) => {
    if (seen.has(field.name)) return [];
    seen.add(field.name);
    const mode = slot.modeFor(field);
    const order = types.indexOf(field.type);
    if (!mode || order < 0) return [];
    return [{ kind: /** @type {const} */ ('field'), field: { ...field }, mode, order,
      affinity: affinity(field, key, hints) }];
  });
  rows.sort((a, b) => b.affinity - a.affinity || a.order - b.order || (a.field.name < b.field.name ? -1 : 1));
  /** @type {Candidate[]} */
  const result = rows.map(({ kind, field, mode }) => ({ kind, field, mode }));
  const title = label || slot.title;
  const taken = new Set(Object.getOwnPropertyNames(state.doc));
  for (const { name } of state.schema.fields) taken.add(fieldPath(name)?.[0]);
  const name = availableFieldName(title, slot.title, taken);
  const type = types.find((type) => slot.modeFor({ name, title, type }));
  if (type) result.push({ kind: 'new', label: '+ New field', field: { name, type, title } });
  return result;
}

/** @param {Block} block @param {DocValues} doc @param {Field} [field] @returns {Preview} */
function previewBlock(block, doc, field) {
  const binding = block.binding;
  const live = binding && resolveBlockValue({ id: block.id, type: block.type, binding: { field: binding.field } }, doc);
  const invalid = field && live !== undefined && !acceptsFieldValue(field.type, live);
  const values = invalid ? {} : doc;
  // Use the contract's display slot even before a field is attached (for example, an action's href).
  const local = !binding && field
    ? { ...block, binding: { field: field.name, mode: bindingSlot(block)?.modeFor(field) } } : block;
  const source = !invalid && live !== undefined
    ? 'field' : typeof binding?.fallback === 'string' ? 'fallback' : 'local';
  return {
    block: structuredClone(projectBlock(block, values)),
    value: structuredClone(resolveBlockValue(local, binding ? values : {})),
    source,
    issue: invalid ? 'binding-value' : null,
  };
}

/** @param {Block} block @param {Field} [field] */
function currentAttachment(block, field) {
  if (!block.binding || block.binding.mode !== undefined || !field) return block;
  const mode = bindingSlot(block)?.modeFor(field);
  return mode ? { ...block, binding: { ...block.binding, mode } } : block;
}

/** Re-read the host snapshot on every transition. Closing or removing the target returns a null picker.
 * @param {BindingState} state @param {Cursor | null} picker @param {PickerAction} [action]
 */
export function reduceBindingPicker(state, picker, action = { type: 'refresh' }) {
  if (action.type === 'close') return null;
  const id = action.type === 'open' ? action.id : picker?.id;
  const block = state.section.blocks.find((entry) => entry.id === id);
  if (!block) return null;

  const rows = candidates(state, block);
  const proposal = rows.find((entry) => entry.kind === 'new');
  const currentField = block.binding?.field ?? null;
  const current = state.schema.fields.find(({ name }) => name === currentField);
  const attachment = currentAttachment(block, current);
  let selection = action.type === 'open' ? null : action.type === 'select' ? action.selection : picker?.selection;
  const name = selection?.kind === 'field' ? selection.name : undefined;
  const row = rows.find((entry) => entry.kind === 'field' && entry.field.name === name);
  if ((selection?.kind === 'field' && !row) || (selection?.kind === 'detach' && !block.binding)
    || (selection?.kind === 'new' && !proposal)) selection = null;

  let preview;
  if (row?.kind === 'field' && row.field.name !== currentField) {
    const next = { ...block, binding: { field: row.field.name, mode: row.mode } };
    preview = previewBlock(next, state.doc, row.field);
  } else if (selection?.kind === 'new') {
    const { binding: _binding, ...standalone } = block;
    preview = previewBlock(standalone, state.doc, proposal.field);
  } else {
    preview = previewBlock(attachment, state.doc, block.binding ? current : proposal?.field);
    if (selection?.kind === 'detach') delete preview.block.binding;
  }
  return {
    id, selection: selection ? { ...selection } : null, candidates: rows, currentField,
    canDetach: Boolean(block.binding), preview,
  };
}

/** A plan is for this host snapshot. Apply each list as one gesture, in its given order.
 * @param {BindingState} state @param {Cursor | null} picker
 * @returns {{ forward: BindingOp[], undo: Inverse[] } | null}
 */
export function planBindingPicker(state, picker) {
  const view = reduceBindingPicker(state, picker);
  if (!view?.selection || view.preview.issue || view.selection.kind === 'new') return null;
  const { id, selection } = view;
  /** @type {BindingOp[]} */ const forward = [];
  if (selection.kind === 'field') {
    const field = selection.name;
    if (field === view.currentField) return null;
    const mode = view.preview.block.binding.mode;
    forward.push({ op: 'bind-field', id, field, mode });
  } else {
    const block = state.section.blocks.find((entry) => entry.id === id);
    const field = state.schema.fields.find(({ name }) => name === view.currentField);
    const attachment = currentAttachment(block, field);
    // Give legacy attachments an explicit mode so detaching can materialize the same slots shown in the preview.
    if (attachment !== block) forward.push({ op: 'bind-field', id, ...attachment.binding });
    forward.push({ op: 'unbind-field', id });
  }
  /** @type {Inverse[]} */ const undo = [];
  let scratch = state;
  for (const op of forward) {
    const result = applyBindingOp(scratch, op);
    scratch = result.state;
    undo.unshift(result.inverse);
  }
  return { forward, undo };
}
