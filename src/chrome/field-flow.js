import { suggestFieldBindings } from '../core/field-suggest.js';
import { applyBoundFieldEdit, createFieldLiveHistory } from '../core/field-live-sync.js';
import { blockWords } from '../model/block-words.js';
import { fieldPath, resolveBlockValue } from '../model/binding.js';
import { shortLabel } from '../model/short-label.js';
import { planInlineBindFlow } from '../ops/inline-bind-flow.js';
import { fillMode, keepOps, losesFormat, ownValue, seenBlock, valueWords } from './filled-block.js';

/** @typedef {import('../model/doc-fields.js').DocField} Field */
/** @typedef {import('./binding-mount.js').Editor} Editor */

/** @param {Editor} editor @param {Field[]} fields */
export function fieldFlow(editor, fields) {
  const state = () => ({ section: editor.section, schema: { type: 'page', fields }, doc: editor.values ?? {} });
  const target = id => editor.section?.blocks.find(b => b.id === id);
  const prose = block => ['paragraph', 'rich-text'].includes(block?.type);
  const quotes = block => blockWords(block) !== null;
  const valueOf = name => resolveBlockValue({ id: '', type: 'paragraph', binding: { field: name } }, state().doc);

  const step = field => `Filled from ${shortLabel(field.title)}`;
  /** What the author sees in the block, as a value for `field`; undefined when that is nothing. */
  const own = (id, field) => {
    const seen = seenBlock(target(id), state().doc);
    return seen ? ownValue(seen, field.type) : undefined;
  };

  function suggest(id) {
    const block = target(id);
    if (!prose(block) || block.binding) return;
    const input = state();
    if (block.tone === 'lead') input.section = { ...input.section,
      blocks: input.section.blocks.map(b => b.id === id ? { ...b, label: 'Ingress' } : b) };
    const rows = suggestFieldBindings(input, id);
    return rows.find(row => row.kind === 'new')?.field;
  }

  // The editor owns the section history. Store just the changed root alongside the binding in that same step,
  // so a dotted path keeps all of its siblings and Undo distinguishes a missing value from null.
  function delta(id, name, doc, created = undefined) {
    const [key] = fieldPath(name);
    const before = Object.hasOwn(state().doc, key) ? { value: state().doc[key] } : {};
    return { op: 'field-value', id, name, before, after: { value: doc[key], ...(created && { created }) } };
  }

  /** @param {string} id @param {Field} field */
  function create(id, field) {
    const { section, schema, doc } = state();
    const [key] = fieldPath(field.name);
    if (Object.hasOwn(doc, key) || section.blocks.some(b => fieldPath(b.binding?.field)?.[0] === key))
      throw new Error('That name already holds a value or binding. Choose another name.');
    const block = target(id), value = own(id, field);
    // Nothing to put in it: the field starts empty, and the panel opens the box for its words.
    if (value === undefined) return editor.apply([
      { op: 'set-block-binding', id, field: field.name, mode: fillMode(block, field.type) },
      { op: 'field-value', id, name: field.name, before: {}, after: { created: field } }], step(field));
    if (!prose(block)) return fill(id, field, value, [...fields, field], field);
    // All three readers take the same section. Plan against it before committing the author's exact key.
    const surfaces = { web: section, email: structuredClone(section), tui: structuredClone(section) };
    const plan = planInlineBindFlow({ surfaces, schema, doc }, id,
      { label: field.title, type: field.type === 'portableDoc' ? 'rich-text' : 'text' }).preview();
    const op = { op: 'set-block-binding', id, field: field.name, mode: plan.binding.mode };
    const next = write(id, field, plan.initialValue, op.mode, [...fields, field]);
    return editor.apply([op, delta(id, field.name, next.doc, field)], step(field));
  }

  function write(id, field, value, mode, list = fields) {
    const { section, doc } = state();
    const blocks = section.blocks.map(b => b.id === id ? { ...b, binding: { field: field.name, mode } } : b);
    return applyBoundFieldEdit({ section: { ...section, blocks }, doc, schema: { type: 'page', fields: list } },
      { id, value }, createFieldLiveHistory()).state;
  }

  function edit(id, value) {
    const block = target(id);
    if (!block.binding) return editor.apply({ op: 'paragraph-content', id, set: { content: value } },
      'Edited paragraph');
    const field = fields.find(f => f.name === block.binding.field);
    const next = write(id, field, value, block.binding.mode);
    // A quote or callout whose saved binding names no mode shows its own words: name it, so it shows these.
    const named = editor.section.blocks.filter(b => quotes(b) && b.binding?.field === field.name && !b.binding.mode)
      .map(b => ({ op: 'set-block-binding', id: b.id, ...b.binding, mode: fillMode(b, field.type) }));
    return editor.apply([...named, delta(id, field.name, next.doc)], `Edited ${shortLabel(field.title)}`);
  }

  /** Binds the block and puts `value` in its field, as one step. */
  function fill(id, field, value, list = fields, created = undefined) {
    const mode = fillMode(target(id), field.type);
    const next = write(id, field, value, mode, list);
    return editor.apply([{ op: 'set-block-binding', id, field: field.name, mode },
      delta(id, field.name, next.doc, created)], step(field));
  }

  /** Fills the block from a field that exists: `overwrite` puts the block's own content in it first. */
  function pick(id, field, overwrite) {
    const value = overwrite ? own(id, field) : undefined;
    return value !== undefined ? fill(id, field, value) : editor.apply(
      { op: 'set-block-binding', id, field: field.name, mode: fillMode(target(id), field.type) }, step(field));
  }

  /** What the block's field shows in it now, undefined when that is nothing. */
  function held(block) {
    const now = seenBlock(block, state().doc);
    if (editor.accept || !block.binding || !now) return;
    if (quotes(block) && blockWords(now).text === blockWords(block).text) return;
    return valueOf(block.binding.field) ?? block.binding.fallback;
  }
  /** The words the block goes back to where Stop filling takes formatting off the page: the author hears it first. */
  const loses = id => losesFormat(target(id), held(target(id))) ? valueWords(ownValue(target(id), 'text')) : null;

  /** Stops filling the block, which keeps what its field showed. */
  function stop(id, label) {
    const block = target(id), value = held(block);
    return editor.apply([{ op: 'clear-block-binding', id }, ...(value == null ? [] : keepOps(block, value))], label);
  }
  return { suggest, prose, target, valueOf, own, create, pick, loses, stop, edit };
}
