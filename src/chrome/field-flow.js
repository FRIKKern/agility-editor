import { drawsField } from '../canvas/field-drawn.js';
import { reduceBindingPicker, planBindingPicker } from '../core/binding-picker.js';
import { suggestFieldBindings } from '../core/field-suggest.js';
import { applyBoundFieldEdit, createFieldLiveHistory } from '../core/field-live-sync.js';
import { fieldPath, resolveBlockValue } from '../model/binding.js';
import { fieldSlot } from '../model/field-slot.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { storedWords } from '../model/word-keys.js';
import { planInlineBindFlow } from '../ops/inline-bind-flow.js';
import { keptValue } from '../ops/kept-value.js';

/** @typedef {import('../model/doc-fields.js').DocField} Field */
/** @typedef {import('./binding-mount.js').Editor} Editor */
/** @typedef {Field & { readOnly?: unknown, required?: unknown }} Marked what the app has marked it as */

/** @param {Editor} editor @param {Field[]} fields */
export function fieldFlow(editor, fields) {
  // What a field says beyond this is the app's. It is kept, and decides nothing here.
  const known = (/** @type {Marked[]} */ list) =>
    list.map(({ name, title, type, readOnly, required }) => ({ name, title, type,
      ...(readOnly && { readOnly: true }), ...(required && { required: true }) }));
  const state = () => ({ section: editor.section, schema: { type: 'page', fields: known(fields) },
    doc: editor.values ?? {} });
  const target = id => editor.section?.blocks.find(b => b.id === id);
  const prose = block => ['paragraph', 'rich-text'].includes(block?.type);
  const valueOf = name => resolveBlockValue({ id: '', type: 'paragraph', binding: { field: name } }, state().doc);

  function suggest(id) {
    const block = target(id);
    if (!prose(block) || block.binding) return;
    const input = state();
    if (block.tone === 'lead') input.section = { ...input.section,
      blocks: input.section.blocks.map(b => b.id === id ? { ...b, label: 'Ingress' } : b) };
    const rows = suggestFieldBindings(input, id);
    return rows.find(row => row.kind === 'new')?.field;
  }

  // The editor owns the section history. Store just the field's own value alongside the binding in that same step, so
  // Undo leaves its siblings under a dotted path as they are by then, and distinguishes a missing value from null.
  function delta(id, name, doc, created = undefined) {
    const path = fieldPath(name);
    return { op: 'field-value', id, name, own: true, before: fieldSlot(state().doc, path),
      after: { ...fieldSlot(doc, path), ...(created && { created }) } };
  }

  /** @param {string} id @param {Field} field */
  function create(id, field) {
    const { section, schema, doc } = state();
    const [key] = fieldPath(field.name);
    if (Object.hasOwn(doc, key) || section.blocks.some(b => fieldPath(b.binding?.field)?.[0] === key))
      throw new Error('That name already holds a value or binding. Choose another name.');
    // All three readers take the same section. Plan against it before committing the author's exact key.
    const surfaces = { web: section, email: structuredClone(section), tui: structuredClone(section) };
    const plan = planInlineBindFlow({ surfaces, schema, doc }, id,
      { label: field.title, type: field.type === 'portableDoc' ? 'rich-text' : 'text' }).preview();
    const op = { op: 'set-block-binding', id, field: field.name, mode: plan.binding.mode };
    const next = write(id, field, plan.initialValue, op.mode, [...fields, field]);
    return editor.apply([op, delta(id, field.name, next.doc, field)], `Filled from ${field.title}`);
  }

  function write(id, field, value, mode, list = fields) {
    const { section, doc } = state();
    const blocks = section.blocks.map(b => b.id === id ? { ...b, binding: { field: field.name, mode } } : b);
    return applyBoundFieldEdit({ section: { ...section, blocks }, doc, schema: { type: 'page', fields: known(list) } },
      { id, value }, createFieldLiveHistory()).state;
  }

  function edit(id, value) {
    const block = target(id);
    if (!block.binding) {
      // Email would show a title used as the paragraph's words above their replacement.
      const set = { content: value, ...(storedWords(block, 'text').key === 'title' && { title: '' }) };
      return editor.apply({ op: 'paragraph-content', id, set }, 'Edited paragraph');
    }
    const field = /** @type {Marked} */ (fields.find(f => f.name === block.binding.field));
    // `write` refuses it too. The form stays open with the words, so this says how to go on.
    if (field.readOnly) throw new Error('This field can’t be changed. Press Cancel paragraph.');
    const next = write(id, field, value, block.binding.mode);
    return editor.apply(delta(id, field.name, next.doc), `Edited ${field.title}`);
  }

  function pick(id, field, overwrite) {
    const selection = /** @type {const} */ ({ kind: 'field', name: field.name });
    const cursor = { id, selection };
    const input = state(), view = reduceBindingPicker(input, cursor);
    const action = planBindingPicker(input, cursor)?.forward[0];
    if (action?.op !== 'bind-field' || view.preview.issue) throw new Error('Choose a compatible field.');
    const op = { op: 'set-block-binding', id, field: field.name, mode: action.mode };
    const label = `Filled from ${field.title}`;
    if (!overwrite) return editor.apply(op, label);
    const block = target(id);
    let value = resolveBlockValue(block, input.doc);
    if (field.type === 'portableDoc' && typeof value === 'string') value = portableParagraph([{ text: value }]);
    const next = write(id, field, value, action.mode);
    return editor.apply([op, delta(id, field.name, next.doc)], label);
  }
  /** Stop filling keeps what the field showed. A stored Hero with a heading keeps its own introduction as before.
   * @param {string} id
   * @param {string} [label] */
  function stop(id, label) {
    const block = target(id), { doc } = state();
    // Without a mode the field fills content, leaving an existing text slot alone.
    const hero = block?.type === 'hero' && (typeof block.heading === 'string'
      || (block.binding?.mode === undefined && typeof block.text === 'string'));
    const set = block && !hero && drawsField(block, doc, fields) ? keptValue(block, doc) : null;
    const clear = { op: 'clear-block-binding', id };
    return editor.apply(set ? [clear, { op: 'keep-value', id, set }] : clear, label);
  }
  return { suggest, prose, target, valueOf, create, pick, edit, stop };
}
