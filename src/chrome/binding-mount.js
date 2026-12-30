import { endForm } from '../canvas/open-form.js';
import { canvasLabel, shortLabel } from '../model/block-name.js';
import { displayBlock, fieldTitle } from '../model/bound-display.js';
import { compatibleTypes, docFields, fieldIssue, MAX_DOC_FIELDS } from '../model/doc-fields.js';
import { fieldGone } from '../model/missing-field.js';
import { mountParagraphEditor } from './paragraph-editor.js';
import { backLabel, broughtBack } from './field-back.js';
import { fieldFlow } from './field-flow.js';
import { fieldsSaid, holdTyped, keptFields, panelFields } from './binding-kept.js';
import { narrow } from './binding-narrow.js';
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
  const flow = fieldFlow(editor, fields);
  function attempt(run) {
    try { run(); } catch (error) { inspector.error(error.message); }
  }
  const report = () => onFields(fields.map((field) => ({ ...field })));

  // Undo names the step by the field's title, as the panel does: "Undo Filled from Form title". Add field back names
  // what it did instead, as its button says it: "Added field “intro” back".
  const bind = (/** @type {string} */ id, /** @type {string} */ field, label = '') => {
    const prior = flow.target(id)?.binding;
    const op = { op: 'set-block-binding', id, field, mode: prior?.mode };
    if (prior?.field === field && Object.hasOwn(prior, 'fallback')) op.fallback = prior.fallback;
    return editor.apply(op, label || `Filled from ${shortLabel(fieldTitle(field, fields))}`);
  };
  const said = fieldsSaid(editor);
  /** What changed the page. An app can answer an Undo later (`accept`), and then only its event tells. The editor tells
   * which block is chosen before that: null until it does. @type {string | null} */
  let cause = '';
  const kept = keptFields(doc, { ...said, step: () => said.step() || cause }, (id) => {
    const block = selectedBlock({ section: editor.section, selected: [id], values: editor.values }, fields);
    return block && { ...block, stored: JSON.stringify(flow.target(id)) };
  });
  holdTyped(editor, 'new field', kept.typed);
  const inspector = createBindingPanel(doc, {
    kept,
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
      const field = flow.target(id)?.binding?.field;
      flow.stop(id, field ? stoppedLabel(field, fields) : undefined);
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
    // The field comes back as it last was here, else titled by its name, as "Add field" makes it.
    onAddBack: (id, name) => {
      const types = selectedBlock(editor, fields)?.compatibleTypes ?? [];
      const last = known.get(name);
      const type = /** @type {DocField['type']} */ (types.includes(last?.type) ? last.type : types[0]);
      const field = { ...last, name, title: last?.title ?? name, type };
      addField(field, id, backLabel(name));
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

  // The list follows Add field back's step (field-back.js). Capture on the editor runs before host bubble listeners,
  // including inside a shadow root.
  /** @param {Event} event */
  const onStep = (event) => {
    if (event.target !== editor) return;
    const detail = /** @type {CustomEvent} */ (event).detail;
    cause = detail?.history ?? '';
    if (detail?.ops?.some(op => op.op === 'field-value' && (op.before.created || op.after.created))) {
      fields.splice(0, fields.length, ...docFields(editor.fields, null));
      report();
    }
    const side = detail?.history, name = side && broughtBack(editor, side, detail.ops);
    if (!name) return;
    const at = fields.findIndex((field) => field.name === name), last = known.get(name);
    if (side === 'undo' && at >= 0) fields.splice(at, 1);
    // After a reload nobody may know the field any more. The block then says so, and offers it back.
    else if (side === 'redo' && at < 0 && last) fields.push({ ...last });
    else return;
    report();
  };
  editor.addEventListener('bp-agility:ops', onStep, true);
  /** @type {Map<string, DocField>} Each field as it last was here. */
  const known = new Map();

  const host = doc.createElement('section');
  panelFields.set(host, kept);
  host.className = 'panel';
  host.id = panelId;
  const heading = doc.createElement('h2');
  heading.id = panelId + '-heading';
  heading.textContent = 'Fill from a field';
  host.setAttribute('aria-labelledby', heading.id);
  // The region's heading names it; a second name would be read twice.
  inspector.panel.removeAttribute('aria-label');
  const empty = doc.createElement('p');
  empty.textContent = 'Select one block on the canvas to fill it from a document field.';
  host.append(heading, empty, inspector.panel, kept.line);
  parent.append(host);
  narrow(inspector.panel);

  const paragraph = mountParagraphEditor(editor, inspector.panel, flow, fields);
  /** @param {Event} [event] what was done; none after a save */
  function sync(event) {
    paragraph.sync();
    for (const field of fields) known.set(field.name, { ...field });
    const block = selectedBlock(editor, fields);
    if (block && flow.prose(flow.target(block.id))) {
      const suggestion = flow.suggest(block.id);
      if (suggestion?.type === 'portableDoc') block.compatibleTypes = ['portableDoc'];
      Object.assign(block, { suggestion });
    }
    if (event?.type === 'bp-agility:select') cause = null;
    inspector.sync({ block, fields: fields.map((field) => ({ ...field })), readOnly: locked(editor),
      stands: !event });
    cause = '';
    empty.hidden = Boolean(block);
  }

  for (const name of EVENTS) editor.addEventListener(name, sync);
  // Only lock the paragraph buttons. Disabling a focused field would take the caret away.
  const Observer = doc.defaultView?.MutationObserver;
  const watch = Observer && new Observer(() => locked(editor) ? paragraph.lock() : sync());
  watch?.observe(editor, { attributeFilter: ['readonly'] });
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
      watch?.disconnect();
      paragraph.destroy();
      for (const name of EVENTS) editor.removeEventListener(name, sync);
      editor.removeEventListener('bp-agility:ops', onStep, true);
      host.remove();
    },
  };
}
