import { suggestFieldBindings } from '../core/field-suggest.js';
import { applyBoundFieldEdit, createFieldLiveHistory } from '../core/field-live-sync.js';
import { fieldPath, resolveBlockValue } from '../model/binding.js';
import { blockWords } from '../model/block-words.js';
import { shortLabel } from '../model/short-label.js';
import { cannotHold, choiceWords, FILL_ANYWAY, loseWords, plainWords, STOP_ANYWAY } from './field-choice.js';
import { carry, fillMode, keepOps, losesFormat, seenBlock, valueWords } from './filled-block.js';

/** @typedef {import('../model/doc-fields.js').DocField} Field */
/** @typedef {import('./binding-mount.js').Editor} Editor */

/** `root` with `value` at `path` below it, its siblings kept. @param {any} root @param {string[]} path */
function placed(root, path, value) {
  if (!path.length) return value;
  const [key, ...rest] = path, own = root && typeof root === 'object' && !Array.isArray(root) ? root : {};
  return { ...own, [key]: placed(own[key], rest, value) };
}

/** @param {Editor} editor @param {Field[]} fields */
export function fieldFlow(editor, fields) {
  const state = () => ({ section: editor.section, schema: { type: 'page', fields }, doc: editor.values ?? {} });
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

  // The editor owns the section history. Store just the changed root alongside the binding in that same step,
  // so a dotted path keeps all of its siblings and Undo distinguishes a missing value from null.
  function delta(id, name, doc, created = undefined) {
    const [key] = fieldPath(name);
    const before = Object.hasOwn(state().doc, key) ? { value: state().doc[key] } : {};
    return { op: 'field-value', id, name, before, after: { value: doc[key], ...(created && { created }) } };
  }

  /**
   * Fills the block from `field`, a new one or one that exists, in one step. What the page shows in the block goes into
   * a field with nothing in it, so nothing leaves the page. Where something would, `ask` puts it to the author first.
   * @param {string} id @param {Field} field @param {boolean} created
   * @param {(question: string, apply: (answer: boolean) => void, answers?: [string, boolean | null][]) => void} ask */
  function fill(id, field, created, ask) {
    const { section, doc } = state(), { name, title, type } = field, path = fieldPath(name), [key] = path;
    if (created && (Object.hasOwn(doc, key) || section.blocks.some(b => fieldPath(b.binding?.field)?.[0] === key)))
      throw new Error('That name already holds a value or binding. Choose another name.');
    const block = target(id), { value, lost } = carry(seenBlock(block, doc), type);
    const bind = (next = undefined) => {
      // Beside the binding, the field's own change: what Undo puts back is its value before, or no field at all.
      const made = created ? field : undefined;
      const change = next !== undefined
        ? delta(id, name, { ...doc, [key]: placed(doc[key], path.slice(1), next) }, made)
        : made && { op: 'field-value', id, name, before: {}, after: { created: made } };
      const ops = [{ op: 'set-block-binding', id, field: name, mode: fillMode(block, type) },
        ...(change ? [change] : [])];
      return editor.apply(ops, `Filled from ${shortLabel(title)}`);
    };
    const held = valueOf(name);
    if (held == null || held === '') {
      if (!lost) return bind(value);
      return ask(lost === 'all' ? cannotHold(title) : plainWords(title), () => bind(value), FILL_ANYWAY);
    }
    if ((value === undefined && !lost) || JSON.stringify(held) === JSON.stringify(value)) return bind();
    if (value === undefined) return ask(cannotHold(title, false), () => bind(), FILL_ANYWAY);
    const words = choiceWords(title, valueWords(held), valueWords(value));
    return ask(lost ? `${words} ${plainWords(title)}` : words, overwrite => bind(overwrite ? value : undefined));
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
    return editor.apply(delta(id, field.name, next.doc), `Edited ${field.title}`);
  }

  /** What the block's field shows in it now, undefined when that is nothing. */
  function held(block) {
    const now = seenBlock(block, state().doc);
    if (editor.accept || !block.binding || !now) return;
    // A quote or callout whose saved binding names no mode shows its own words, not the field's.
    if (blockWords(block) && blockWords(now).text === blockWords(block).text) return;
    return valueOf(block.binding.field) ?? block.binding.fallback;
  }

  /** Stops filling the block, which keeps what its field showed; asks first where it can't. */
  function stop(id, label, title, ask) {
    const block = target(id), value = held(block);
    const clear = () => editor.apply([{ op: 'clear-block-binding', id },
      ...(value == null ? [] : keepOps(block, value))], label);
    if (!losesFormat(block, value)) return clear();
    return ask(loseWords(title, valueWords(carry(block, 'text').value)), clear, STOP_ANYWAY);
  }
  return { suggest, prose, target, valueOf, fill, stop, edit };
}
