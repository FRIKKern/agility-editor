import { canvasLabel, shortLabel } from '../model/block-name.js';
import { displayBlock, fieldTitle } from '../model/bound-display.js';
import { compatibleTypes, docFields, fieldIssue, MAX_DOC_FIELDS } from '../model/doc-fields.js';
import { createBindingPanel } from './binding-panel.js';

export { compatibleTypes, fieldIssue };

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ id: string, label: string, binding: string | null, compatibleTypes: string[] }} PanelBlock */
/**
 * The parts of <bp-agility> the panel reads and writes. Every binding change is a host-local editor op
 * (`set-block-binding`, `clear-block-binding`), so it shares the canvas history: undo and redo restore the previous
 * binding like any other edit. The controller refuses those ops while an acceptor is set, so only a host that keeps
 * its own draft, such as the standalone page, can bind here.
 * @typedef {Node & {
 *   section: { blocks: BindingBlock[] } | null, selected: string[], readOnly: boolean,
 *   apply: (ops: object, label?: string) => boolean,
 * }} Editor
 */

const EVENTS = ['bp-agility:select', 'bp-agility:ops', 'bp-agility:error'];
const WRAP = { boxSizing: 'border-box', maxWidth: '100%', height: 'auto', minHeight: 'var(--bark-button-height)',
  paddingBlock: 'var(--ui-spacing, 0.25rem)', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'start' };

/**
 * What the panel shows for the editor's current selection: one selected block, or nothing.
 * @param {Pick<Editor, 'section' | 'selected'>} editor @param {DocField[]} [fields] @returns {PanelBlock | null}
 */
export function selectedBlock({ section, selected }, fields) {
  const block = selected.length === 1 ? section?.blocks.find(({ id }) => id === selected[0]) : undefined;
  if (!block) return null;
  const field = block.binding?.field;
  const types = block.type === 'cards' || block.type === 'divider' ? [] : compatibleTypes(block, block.binding?.mode);
  return { id: block.id, label: canvasLabel(displayBlock(block, {}, fields)),
    binding: typeof field === 'string' ? field : null, compatibleTypes: types };
}

/**
 * Mounts the field binding panel as a `.panel` region in `parent` and keeps it in step with the editor's selection.
 *
 * The document's field list is the host's: seeded by `fields`, grown by "New field", and reported through `onFields`
 * on each change so the host can save it with its draft. `load(draft)` replaces it from a saved draft (the standalone
 * shell's onSaved, which also covers a reset), recovering a field for any
 * bound block the saved list lacks. A binding is a block slot and goes through `editor.apply`. Undoing a
 * create-and-bind restores the block's previous binding, and the host that keeps the list takes the new field out
 * until Redo binds it again (the standalone shell, field-ledger.js).
 * A refused bind (read-only, or an acceptor set) takes the new field back out, so create-and-bind is one step.
 * The panel follows the editor's events; the host calls `sync` (or `load`) after it replaces `editor.section`, since
 * a new section emits no event.
 * @param {Editor} editor @param {Element} parent
 * @param {{ fields?: DocField[], onFields?: (fields: DocField[]) => void }} [options]
 */
export function mountBindingPanel(editor, parent, { fields: seed = [], onFields = () => {} } = {}) {
  const doc = parent.ownerDocument;
  /** @type {DocField[]} */
  const fields = [];
  for (const field of seed) if (!fieldIssue(fields, field)) fields.push({ ...field });
  const report = () => onFields(fields.map((field) => ({ ...field })));

  // Undo names the step by the field's title, as the panel does: "Undo Filled from Form title".
  const bind = (/** @type {string} */ id, /** @type {string} */ field) =>
    editor.apply({ op: 'set-block-binding', id, field,
      mode: editor.section?.blocks.find((block) => block.id === id)?.binding?.mode },
    `Filled from ${shortLabel(fieldTitle(field, fields))}`);
  const inspector = createBindingPanel(doc, {
    onBind: (id, field) => {
      if (fields.some(({ name }) => name === field)) bind(id, field);
      sync();
    },
    onUnbind: (id) => {
      const field = editor.section?.blocks.find((block) => block.id === id)?.binding?.field;
      const label = field ? `Stopped filling from ${shortLabel(fieldTitle(field, fields))}` : undefined;
      editor.apply({ op: 'clear-block-binding', id }, label);
      sync();
    },
    onCreateField: ({ name, title, type, bindBlockId }) => {
      const block = selectedBlock(editor, fields);
      const field = { name, title: title.trim(), type: /** @type {DocField['type']} */ (type) };
      if (fields.length < MAX_DOC_FIELDS && block?.id === bindBlockId
        && block.compatibleTypes.includes(type) && !fieldIssue(fields, field)) {
        fields.push(field);
        // Reported before the bind, so the save its ops event starts carries the new field. One step: a refused
        // binding takes its new field back out. With no acceptor an apply settles at once (an acceptor refuses the
        // verb outright), so no pending apply can leave the field behind.
        report();
        if (!bind(bindBlockId, name)) {
          fields.pop();
          report();
        }
      }
      sync();
    },
  });

  const host = doc.createElement('section');
  host.className = 'panel';
  host.id = 'field-binding';
  const heading = doc.createElement('h2');
  heading.id = 'field-binding-heading';
  heading.textContent = 'Fill from a field';
  host.setAttribute('aria-labelledby', heading.id);
  // The region's heading names it; a second "Fill from a field" name would be read twice.
  inspector.panel.removeAttribute('aria-label');
  const empty = doc.createElement('p');
  empty.textContent = 'Select one block on the canvas to fill it from a document field.';
  host.append(heading, empty, inspector.panel);
  parent.append(host);
  // Its one column follows the window, so nothing scrolls sideways on a phone at 200 % text (WCAG 1.4.10): the
  // fields narrow, and a button's words wrap inside it, growing it down rather than out.
  const creation = /** @type {HTMLElement} */ (inspector.panel.querySelector('[data-slot=agility-field-creation]'));
  for (const grid of [inspector.panel, creation]) grid.style.gridTemplateColumns = 'minmax(0, 1fr)';
  for (const button of inspector.panel.querySelectorAll('[data-slot=button]')) {
    Object.assign(/** @type {HTMLElement} */ (button).style, WRAP);
  }
  // BarkUI's select is at least 12rem wide: 384 px at 200 % text.
  for (const trigger of inspector.panel.querySelectorAll('[data-slot=select-trigger]')) {
    /** @type {HTMLElement} */ (trigger).style.minInlineSize = '0';
  }

  function sync() {
    const block = selectedBlock(editor, fields);
    inspector.sync({ block, fields: fields.map((field) => ({ ...field })), readOnly: editor.readOnly });
    empty.hidden = Boolean(block);
  }

  for (const name of EVENTS) editor.addEventListener(name, sync);
  sync();

  /** @param {{ section?: { blocks?: unknown } | null, fields?: unknown }} draft */
  function load({ section, fields: saved } = {}) {
    fields.splice(0, fields.length, ...docFields(saved, section));
    report();
    sync();
  }

  return {
    host,
    sync,
    load,
    setFields(list) {
      fields.splice(0, fields.length, ...list);
      sync();
    },
    get fields() { return fields.map((field) => ({ ...field })); },
    destroy() {
      for (const name of EVENTS) editor.removeEventListener(name, sync);
      host.remove();
    },
  };
}
