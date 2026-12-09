import { canvasLabel } from '../canvas/grid.js';
import { bindingFinding, isFieldType } from '../model/binding.js';
import { displayBlock } from '../model/bound-display.js';
import { createBindingPanel } from './binding-panel.js';

/** @typedef {import('../model/binding.js').FieldSchema} FieldSchema */
/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {{ name: string, title: string, type: FieldSchema['type'] }} DocField */
/** @typedef {{ id: string, label: string, binding: string | null, compatibleTypes: string[] }} PanelBlock */
/**
 * The parts of <bp-agility> the panel reads and writes. Every binding change is a host-local editor op
 * (`set-block-binding`, `clear-block-binding`), so it shares the canvas history: undo and redo restore the previous
 * binding like any other edit. The controller refuses those ops while an acceptor is set, so only a host that keeps
 * its own draft, such as the standalone page, can bind here.
 * @typedef {Node & {
 *   section: { blocks: BindingBlock[] } | null, selected: string[], readOnly: boolean,
 *   apply: (ops: object) => boolean,
 * }} Editor
 */

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);
const EVENTS = ['bp-agility:select', 'bp-agility:ops', 'bp-agility:error'];
const PROBE = 'field';

/** The field types the binding model lets this block take, in a stable order. @param {BindingBlock} block */
export function compatibleTypes(block) {
  const probe = { ...block, binding: { field: PROBE } };
  return TYPES.filter((type) =>
    !bindingFinding(probe, { type: 'document', fields: [{ name: PROBE, title: PROBE, type }] }, 'binding'));
}

/**
 * What the panel shows for the editor's current selection: one selected block, or nothing.
 * @param {Pick<Editor, 'section' | 'selected'>} editor @returns {PanelBlock | null}
 */
export function selectedBlock({ section, selected }) {
  const block = selected.length === 1 ? section?.blocks.find(({ id }) => id === selected[0]) : undefined;
  if (!block) return null;
  const field = block.binding?.field;
  return { id: block.id, label: canvasLabel(displayBlock(block)),
    binding: typeof field === 'string' ? field : null, compatibleTypes: compatibleTypes(block) };
}

/** A new field request the field list can take, or why not. @param {DocField[]} fields @param {DocField} field */
export function fieldIssue(fields, { name, title, type }) {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) return 'field-name';
  if (fields.some((field) => field.name === name)) return 'field-exists';
  if (typeof title !== 'string' || !title.trim()) return 'field-title';
  if (!isFieldType(type)) return 'field-type';
  return '';
}

/**
 * Mounts the field binding panel as a `.panel` region in `parent` and keeps it in step with the editor's selection.
 *
 * Seam: the standalone draft stores a section only, so the document's field list is page-local state here, seeded
 * by `fields` and grown by "New field". A binding is a block slot and goes through `editor.apply`. Undoing a
 * create-and-bind restores the block's previous binding; the new field stays in the list, so redo still finds it.
 * A refused bind (read-only, or an acceptor set) takes the new field back out, so create-and-bind is one step.
 * The panel follows the editor's events; the host calls `sync` after it replaces `editor.section` (the standalone
 * shell's onSaved), since a new section emits no event.
 * @param {Editor} editor @param {Element} parent @param {{ fields?: DocField[] }} [options]
 */
export function mountBindingPanel(editor, parent, { fields: seed = [] } = {}) {
  const doc = parent.ownerDocument;
  /** @type {DocField[]} */
  const fields = [];
  for (const field of seed) if (!fieldIssue(fields, field)) fields.push({ ...field });

  const bind = (/** @type {string} */ id, /** @type {string} */ field) =>
    editor.apply({ op: 'set-block-binding', id, field });
  const inspector = createBindingPanel(doc, {
    onBind: (id, field) => {
      if (fields.some(({ name }) => name === field)) bind(id, field);
      sync();
    },
    onUnbind: (id) => {
      editor.apply({ op: 'clear-block-binding', id });
      sync();
    },
    onCreateField: ({ name, title, type, bindBlockId }) => {
      const block = selectedBlock(editor);
      const field = { name, title: title.trim(), type: /** @type {DocField['type']} */ (type) };
      if (block?.id === bindBlockId && block.compatibleTypes.includes(type) && !fieldIssue(fields, field)) {
        fields.push(field);
        // One step: a refused binding takes its new field back out. With no acceptor an apply settles at once (an
        // acceptor refuses the verb outright), so no pending apply can leave the field behind.
        if (!bind(bindBlockId, name)) fields.pop();
      }
      sync();
    },
  });

  const host = doc.createElement('section');
  host.className = 'panel';
  host.id = 'field-binding';
  const heading = doc.createElement('h2');
  heading.id = 'field-binding-heading';
  heading.textContent = 'Field binding';
  host.setAttribute('aria-labelledby', heading.id);
  // The region's heading names it; a second "Field binding" name would be read twice.
  inspector.panel.removeAttribute('aria-label');
  const empty = doc.createElement('p');
  empty.textContent = 'Select one block on the canvas to bind it to a document field.';
  host.append(heading, empty, inspector.panel);
  parent.append(host);

  function sync() {
    const block = selectedBlock(editor);
    inspector.sync({ block, fields: fields.map((field) => ({ ...field })), readOnly: editor.readOnly });
    empty.hidden = Boolean(block);
  }

  for (const name of EVENTS) editor.addEventListener(name, sync);
  sync();

  return {
    host,
    sync,
    get fields() { return fields.map((field) => ({ ...field })); },
    destroy() {
      for (const name of EVENTS) editor.removeEventListener(name, sync);
      host.remove();
    },
  };
}
