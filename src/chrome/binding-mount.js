import { endForm } from '../canvas/open-form.js';
import { canvasLabel, shortLabel } from '../model/block-name.js';
import { displayBlock, fieldTitle } from '../model/bound-display.js';
import { compatibleTypes, docFields, fieldIssue, MAX_DOC_FIELDS } from '../model/doc-fields.js';
import { fieldGone } from '../model/missing-field.js';
import { mountParagraphEditor } from './paragraph-editor.js';
import { fieldFlow } from './field-flow.js';
import { createBindingPanel } from './binding-panel.js';
import { locked } from './save-lock.js';

export { compatibleTypes, fieldIssue };

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ id: string, label: string, binding: string | null, compatibleTypes: string[] }} PanelBlock */
/**
 * The parts of <bp-agility> the panel reads and writes. Every binding change is a host-local editor op
 * (`set-block-binding`, `clear-block-binding`), so it shares the canvas history: undo and redo restore the previous
 * binding like any other edit. The controller refuses those ops while an acceptor is set, so only a host that keeps
 * its own draft, such as the standalone page, can bind here.
 * @typedef {HTMLElement & {
 *   values?: Record<string, unknown>, fields?: import('../model/bound-display.js').FieldTitles,
 *   section: { blocks: BindingBlock[] } | null, selected: string[], readOnly: boolean,
 *   accept?: ((...args: never[]) => unknown) | null,
 *   apply: (ops: object, label?: string) => boolean,
 * }} Editor
 */

const EVENTS = ['bp-agility:select', 'bp-agility:ops', 'bp-agility:error'];
const WRAP = { boxSizing: 'border-box', maxWidth: '100%', height: 'auto', minHeight: 'var(--bark-button-height)',
  paddingBlock: 'var(--ui-spacing, 0.25rem)', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'start' };

/**
 * What the panel shows for the editor's current selection: one selected block, or nothing.
 * @param {Pick<Editor, 'section' | 'selected' | 'values'>} editor @param {DocField[]} [fields]
 * @returns {PanelBlock | null}
 */
export function selectedBlock({ section, selected, values }, fields) {
  const block = selected.length === 1 ? section?.blocks.find(({ id }) => id === selected[0]) : undefined;
  if (!block) return null;
  const field = block.binding?.field;
  const types = block.type === 'cards' || block.type === 'divider' ? [] : compatibleTypes(block, block.binding?.mode);
  return { id: block.id, label: canvasLabel(displayBlock(block, values, fields)),
    binding: typeof field === 'string' ? field : null, compatibleTypes: types };
}

/** Stop filling's step, by the field's title, or in quotes when `fields` lacks it, as the panel names it.
 * @param {string} field @param {readonly DocField[]} fields */
export const stoppedLabel = (field, fields) =>
  `Stopped filling from ${fieldGone(field, fields) ? `“${field}”` : shortLabel(fieldTitle(field, fields))}`;

/**
 * Mounts the field binding panel as a `.panel` region in `parent` and keeps it in step with the editor's selection.
 *
 * The document's field list is the host's: seeded by `fields`, grown by "New field", and reported through `onFields`
 * on each change so the host can save it with its draft. `load(draft)` replaces it from a saved draft (the standalone
 * shell's onSaved, which also covers a reset). A draft with no list gets a field for each bound block; a list that
 * lacks a bound field leaves it out, and the panel says so and offers "Add field back". A binding is a block slot
 * and goes through `editor.apply`. Undoing a create-and-bind restores the block's previous binding, and the host that
 * keeps the list takes the new field out until Redo binds it again (the standalone shell, field-ledger.js).
 * A refused bind (read-only, or an acceptor set) takes the new field back out, so create-and-bind is one step.
 * The panel follows the editor's events; the host calls `sync` (or `load`) after it replaces `editor.section`, since
 * a new section emits no event.
 * @param {Editor} editor @param {Element} parent
 * @param {{ panelId?: string, fields?: DocField[], values?: Record<string, unknown>,
 *   onFields?: (fields: DocField[]) => void }} [options]
 */
export function mountBindingPanel(editor, parent, {
  panelId = 'field-binding', fields: seed = [], values, onFields = () => {},
} = {}) {
  const doc = parent.ownerDocument;
  /** @type {DocField[]} */
  const fields = [];
  for (const field of seed) if (!fieldIssue(fields, field)) fields.push({ ...field });
  if (seed.length) editor.fields = fields.slice();
  if (values) editor.values = values;
  const flow = fieldFlow(editor, fields, () => {
    steps += 1;
    for (const back of backs) back.step += Number(back.undone);
  });
  function attempt(run) {
    try { run(); } catch (error) { inspector.error(error.message); }
  }
  const report = () => onFields(fields.map((field) => ({ ...field })));

  // Undo names the step by the field's title, as the panel does: "Undo Filled from Form title". Add field back names
  // what it did instead, as its button says it: "Added field “intro” back".
  const bind = (/** @type {string} */ id, /** @type {string} */ field, label = '') =>
    editor.apply({ op: 'set-block-binding', id, field,
      mode: editor.section?.blocks.find((block) => block.id === id)?.binding?.mode },
    label || `Filled from ${shortLabel(fieldTitle(field, fields))}`);
  const inspector = createBindingPanel(doc, {
    onBind: (id, field) => {
      const chosen = fields.find(f => f.name === field);
      if (!chosen) return;
      const pick = overwrite => attempt(() => endForm(editor) && flow.pick(id, chosen, overwrite));
      if (flow.valueOf(field) != null) return inspector.confirmField(fieldTitle(field, fields), pick);
      if (flow.prose(flow.target(id))) pick(false);
      else bind(id, field);
      sync();
    },
    onUnbind: (id) => {
      if (!endForm(editor)) return;
      const field = editor.section?.blocks.find((block) => block.id === id)?.binding?.field;
      editor.apply({ op: 'clear-block-binding', id }, field ? stoppedLabel(field, fields) : undefined);
      sync();
    },
    onCreateField: ({ name, title, type, bindBlockId }) => {
      if (!endForm(editor)) return;
      const field = { name, title: title.trim(), type: /** @type {DocField['type']} */ (type) };
      // Only local drafts can commit a field value. With an acceptor, let addField report and roll back the bind.
      if (!editor.accept && flow.prose(flow.target(bindBlockId))) {
        return attempt(() => flow.create(bindBlockId, field));
      }
      addField(field, bindBlockId);
      sync();
    },
    // The field comes back with the title and type it last had here, else titled by its name, as "Add field" makes it.
    onAddBack: (id, name) => {
      const types = selectedBlock(editor, fields)?.compatibleTypes ?? [];
      const last = known.get(name);
      const type = /** @type {DocField['type']} */ (types.includes(last?.type) ? last.type : types[0]);
      const field = { name, title: last?.title ?? name, type };
      if (addField(field, id, `Added field “${name}” back`)) backs.push({ field, step: steps, undone: false });
      sync();
    },
  });

  /** Adds `field` and binds the block to it, as one step. @param {DocField} field @param {string} id */
  function addField(field, id, label = '') {
    const block = selectedBlock(editor, fields);
    if (fields.length >= MAX_DOC_FIELDS || block?.id !== id || !block.compatibleTypes.includes(field.type)
      || fieldIssue(fields, field)) return false;
    fields.push(field);
    // Reported before the bind, so the save that starts carries the new field. One step: a refused
    // binding takes its new field back out. With no acceptor an apply settles at once (an acceptor refuses the
    // verb outright), so no pending apply can leave the field behind.
    report();
    if (bind(id, field.name, label)) return true;
    fields.pop();
    report();
    return false;
  }

  // Add field back binds a block that was bound already, so its Undo leaves the section bound as before and only the
  // list tells the two apart. The list follows that step here: steps are counted from the editor's ops events, and
  // capture on the editor runs before host bubble listeners, including inside a shadow root.
  let steps = 0;
  /** @type {{ field: DocField, step: number, undone: boolean }[]} */ let backs = [];
  /** @param {Event} event */
  const onStep = (event) => {
    if (event.target !== editor) return;
    const detail = /** @type {CustomEvent} */ (event).detail;
    if (detail?.ops?.some(op => op.op === 'field-value' && (op.before.created || op.after.created))) {
      fields.splice(0, fields.length, ...docFields(editor.fields, null));
      report();
    }
    const side = detail?.history;
    steps += side === 'undo' ? -1 : 1;
    backs = backs.filter(({ undone }) => side || !undone);
    for (const back of backs) {
      const at = fields.findIndex(({ name }) => name === back.field.name);
      if (side === 'undo' && !back.undone && steps < back.step && at >= 0) fields.splice(at, 1);
      else if (side === 'redo' && back.undone && steps === back.step && at < 0) fields.push({ ...back.field });
      else continue;
      back.undone = !back.undone;
      report();
    }
  };
  editor.addEventListener('bp-agility:ops', onStep, true);
  /** @type {Map<string, DocField>} The title and type each field last had here. */
  const known = new Map();

  const host = doc.createElement('section');
  host.className = 'panel';
  host.id = panelId;
  const heading = doc.createElement('h2');
  heading.id = panelId + '-heading';
  heading.textContent = 'Fill from a field';
  host.setAttribute('aria-labelledby', heading.id);
  // The heading names it; a second name would be read twice.
  inspector.panel.removeAttribute('aria-label');
  const empty = doc.createElement('p');
  empty.textContent = 'Select one block on the canvas to fill it from a document field.';
  host.append(heading, empty, inspector.panel);
  parent.append(host);
  // One column as wide as the window: a phone at 200 % never scrolls aside.
  const creation = /** @type {HTMLElement} */ (inspector.panel.querySelector('[data-slot=agility-field-creation]'));
  for (const grid of [inspector.panel, creation]) grid.style.gridTemplateColumns = 'minmax(0, 1fr)';
  for (const button of inspector.panel.querySelectorAll('[data-slot=button]')) {
    Object.assign(/** @type {HTMLElement} */ (button).style, WRAP);
  }
  // BarkUI's select is 12rem or more: 384 px at 200 %.
  for (const trigger of inspector.panel.querySelectorAll('[data-slot=select-trigger]')) {
    /** @type {HTMLElement} */ (trigger).style.minInlineSize = '0';
  }

  const paragraph = mountParagraphEditor(editor, inspector.panel, flow, fields);
  function sync() {
    paragraph.sync();
    for (const field of fields) known.set(field.name, { ...field });
    const block = selectedBlock(editor, fields);
    if (block && flow.prose(flow.target(block.id))) {
      const suggestion = flow.suggest(block.id);
      if (suggestion?.type === 'portableDoc') block.compatibleTypes = ['portableDoc'];
      Object.assign(block, { suggestion });
    }
    inspector.sync({ block, fields: fields.map((field) => ({ ...field })), readOnly: locked(editor) });
    empty.hidden = Boolean(block);
  }

  for (const name of EVENTS) editor.addEventListener(name, sync);
  sync();

  /** @param {{ section?: { blocks?: unknown } | null, fields?: unknown }} draft */
  function load({ section, fields: saved } = {}) {
    // A saved list is the author's: a bound field it lacks stays out, and the panel offers it back.
    fields.splice(0, fields.length, ...docFields(saved, Array.isArray(saved) ? null : section));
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
      paragraph.destroy();
      for (const name of EVENTS) editor.removeEventListener(name, sync);
      editor.removeEventListener('bp-agility:ops', onStep, true);
      host.remove();
    },
  };
}
