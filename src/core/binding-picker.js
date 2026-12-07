import { acceptsFieldValue, bindingFinding, fieldPath, projectBlock, resolveBlockValue } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { applyBindingOp } from '../ops/binding.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {NonNullable<Binding['mode']>} Mode */
/** @typedef {import('../model/binding.js').FieldSchema} Field */
/** @typedef {Field['type']} FieldType */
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

/** @typedef {{ title: string, types: FieldType[], hints: string[], legacyModes?: Mode[] }} Profile */
/** @type {Profile} */
const prose = { title: 'Body', types: ['text', 'portableDoc', 'string'], hints: ['body', 'copy', 'description'] };
/** @type {Profile} */
const link = { title: 'Link', types: ['url'], hints: ['link', 'url', 'destination', 'href'], legacyModes: ['link'] };
/** @type {Profile} */
const media = { title: 'Image', types: ['image'], hints: ['image', 'photo', 'cover', 'media'] };

/** @type {Map<string, Profile>} */
const profiles = new Map([
  ['heading', { title: 'Title', types: ['string', 'text'], hints: ['title', 'heading', 'headline'] }],
  ['paragraph', prose],
  ['text', { ...prose, legacyModes: ['text', 'rich'] }],
  ['rich-text', { ...prose, legacyModes: ['rich'] }],
  ['quote', { ...prose, title: 'Quote', hints: ['quote', ...prose.hints] }],
  ['callout', { ...prose, title: 'Callout', hints: ['callout', ...prose.hints] }],
  ['action', link], ['link', link], ['button', link],
  ['figure', media], ['image', media],
  ['toggle', { title: 'Enabled', types: ['boolean'], hints: ['enabled', 'active'], legacyModes: ['value'] }],
  ['counter', { title: 'Count', types: ['number'], hints: ['count', 'total'], legacyModes: ['value'] }],
]);

/** @param {Block} block @returns {FieldType[]} */
function typeOrder(block) {
  const types = profiles.get(block.type)?.types ?? [];
  return types.includes('portableDoc') && acceptsFieldValue('portableDoc', block.content)
    ? ['portableDoc', ...types.filter((type) => type !== 'portableDoc')]
    : types;
}

/** @param {Block} block @param {Field} field */
function modeFor(block, field) {
  const modes = Object.hasOwn(BLOCK_CONTRACTS, block.type)
    ? BLOCK_CONTRACTS[block.type].bindingModes
    : profiles.get(block.type)?.legacyModes ?? [];
  const schema = { type: '', fields: [field] };
  return /** @type {readonly Mode[]} */ (modes).find((mode) =>
    !bindingFinding({ ...block, binding: { field: field.name, mode } }, schema, 'binding'));
}

/** @param {string} value */
function slug(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** @param {Field} field @param {string} label @param {Profile} profile */
function affinity(field, label, profile) {
  const leaf = slug(field.name.split('.').at(-1));
  const title = typeof field.title === 'string' ? slug(field.title) : '';
  if (label && (label === leaf || label === title || label === slug(field.name))) return 2;
  const words = [...leaf.split('_'), ...title.split('_')];
  return profile.hints.some((hint) => words.includes(hint)) ? 1 : 0;
}

/** @param {string} title @param {Profile} profile @param {BindingState} state */
function availableSlug(title, profile, { doc, schema }) {
  const taken = new Set([...Object.getOwnPropertyNames(doc), ...schema.fields.map(({ name }) => fieldPath(name)?.[0])]);
  let base = slug(title);
  if (/^[0-9]/.test(base)) base = `field_${base}`;
  if (!fieldPath(base)) base = slug(profile.title);
  let name = base;
  for (let suffix = 2; taken.has(name); suffix++) name = `${base}_${suffix}`;
  return name;
}

/** @param {BindingState} state @param {Block} block @returns {Candidate[]} */
function candidates(state, block) {
  const profile = profiles.get(block.type);
  if (!profile) return [];
  const types = typeOrder(block);
  const label = typeof block.label === 'string' ? block.label.trim() : '';
  const key = slug(label);
  const seen = new Set();
  const rows = state.schema.fields.flatMap((field) => {
    if (seen.has(field.name)) return [];
    seen.add(field.name);
    const mode = modeFor(block, field);
    const order = types.indexOf(field.type);
    if (!mode || order < 0) return [];
    return [{ kind: /** @type {const} */ ('field'), field: { ...field }, mode, order,
      affinity: affinity(field, key, profile) }];
  });
  rows.sort((a, b) => b.affinity - a.affinity || a.order - b.order || (a.field.name < b.field.name ? -1 : 1));
  /** @type {Candidate[]} */
  const result = rows.map(({ kind, field, mode }) => ({ kind, field, mode }));
  const title = label || profile.title;
  const name = availableSlug(title, profile, state);
  const type = types.find((type) => modeFor(block, { name, title, type }));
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
    ? { ...block, binding: { field: field.name, mode: modeFor(block, field) } } : block;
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
  const mode = modeFor(block, field);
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
