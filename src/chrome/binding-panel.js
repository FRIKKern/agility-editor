import { fieldPath } from '../model/binding.js';
import { fieldTypeName } from '../model/block-type-name.js';
import { fieldTitle, shortFieldTitle } from '../model/bound-display.js';
import { MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { withoutStop } from '../model/short-label.js';
import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';

const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const NAME_REQUIRED = 'Enter a field name.';
let titleHints = 0;

// Fixed BarkUI slot markup. Document and schema values enter through DOM properties.
const MARKUP = `
<section data-slot="agility-binding-panel" aria-label="Fill from a field" hidden>
  <p data-slot="agility-current-binding" aria-live="polite" aria-atomic="true" tabindex="-1"
    style="overflow-wrap:anywhere"
    ><span></span><span></span><span></span></p>
  <ui-field data-slot="field">
    <ui-field-label data-slot="field-label">Document field</ui-field-label>
    <ui-select data-slot="select" aria-label="Document field" disabled>
      <ui-select-trigger>
        <button data-slot="select-trigger" type="button" aria-label="Document field"
          style="min-inline-size:0;block-size:auto;min-block-size:calc(var(--ui-spacing)*9);
          padding-block:var(--ui-spacing)">
          <ui-select-value placeholder="Choose a field" style="min-inline-size:0;overflow-wrap:anywhere"
          ></ui-select-value>
        </button>
      </ui-select-trigger>
      <template>
        <ui-select-content style="box-sizing:border-box;inline-size:var(--anchor-width);overflow-wrap:anywhere"
        ></ui-select-content>
      </template>
    </ui-select>
  </ui-field>
  <div data-slot="agility-binding-actions"></div>
  <div data-slot="agility-field-creation" role="group" aria-label="New document field">
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Field name</ui-field-label>
      <ui-input>
        <input data-slot="input" aria-label="Field name" required>
      </ui-input>
      <ui-field-error data-slot="field-error">${NAME_REQUIRED}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Field title</ui-field-label>
      <ui-input>
        <input data-slot="input" aria-label="Field title" maxlength="120" required>
      </ui-input>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Field type</ui-field-label>
      <ui-select data-slot="select" aria-label="Field type" disabled>
        <ui-select-trigger>
          <button data-slot="select-trigger" type="button" aria-label="Field type">
            <ui-select-value placeholder="Choose a type"></ui-select-value>
          </button>
        </ui-select-trigger>
      </ui-select>
    </ui-field>
  </div>
</section>`;

/** @typedef {{ value: string, label: string }} Option */
/**
 * @typedef {HTMLElement & {
 *   items: Option[], value: string | null, close?: () => void, api?: { close: () => void }
 * }} SelectPart
 */
/** @typedef {{ name: string, title?: string, type: string }} Field */
/** @typedef {{ id: string, label: string, binding?: string | null, compatibleTypes: string[] }} Block */
/** @typedef {{ block: Block | null, fields?: Field[], readOnly?: boolean }} BindingState */
/** @typedef {{ name: string, title: string, type: string, bindBlockId: string }} FieldRequest */

/**
 * @param {SelectPart} select
 * @param {Option[]} options
 * @param {string | null} value
 * @param {boolean} locked
 * @param {boolean} changedBlock
 */
function syncSelect(select, options, value, locked, changedBlock) {
  const disabled = locked || options.length === 0;
  if (disabled || changedBlock) {
    if (select.close) select.close();
    else select.api?.close();
  }
  const previous = select.items;
  const changed = previous?.length !== options.length || options.some(({ value, label }, i) =>
    value !== previous[i].value || label !== previous[i].label);
  if (changed) select.items = options;
  if (select.value !== value) {
    // BarkUI's select ignores value changes while disabled.
    select.removeAttribute('disabled');
    select.value = value;
  }
  select.toggleAttribute('disabled', disabled);
}

/** @param {Field[]} fields */
function fieldLabels(fields) {
  const entries = fields.map((field) => [field.name, shortFieldTitle(field.name, [field])]);
  const counts = new Map();
  for (const [, label] of entries) counts.set(label, (counts.get(label) ?? 0) + 1);
  return new Map(entries.map(([name, label]) => [name, counts.get(label) > 1 ? `${label} (${name})` : label]));
}

/**
 * Builds a controlled inspector. The host supplies schema compatibility and applies requests through callbacks.
 * @param {Document} doc
 * @param {{
 *   onBind: (blockId: string, fieldName: string) => void,
 *   onUnbind: (blockId: string) => void,
 *   onCreateField: (request: FieldRequest) => void,
 * }} options
 */
export function createBindingPanel(doc, { onBind, onUnbind, onCreateField }) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const summary = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-current-binding"]'));
  const [fieldSelect, typeSelect] = /** @type {NodeListOf<SelectPart>} */ (panel.querySelectorAll('ui-select'));
  const picker = /** @type {HTMLElement} */ (fieldSelect.closest('ui-field'));
  const [nameInput, titleInput] = panel.querySelectorAll('input');
  const nameField = nameInput.closest('ui-field');
  const nameError = nameField.querySelector('ui-field-error');
  const creation = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-field-creation"]'));
  const limitHint = doc.createElement('p');
  limitHint.dataset.slot = 'agility-field-limit';
  limitHint.textContent = TOO_MANY_FIELDS;
  limitHint.setAttribute('aria-live', 'polite');
  limitHint.hidden = true;

  /** @type {Block | null} */ let block = null;
  let locked = true;
  let atLimit = false;
  let fieldNames = new Set();
  let compatibleNames = new Set();
  let compatibleTypes = new Set();
  /** @type {string | null} */ let submittedName = null;

  function canBind() {
    return !locked && compatibleNames.has(fieldSelect.value) && fieldSelect.value !== block.binding;
  }

  /** @param {string} name */
  function fieldNameIssue(name) {
    if (Boolean(name) && fieldNames.has(name)) return 'A field with this name already exists.';
    if (!name) return NAME_REQUIRED;
    if (!FIELD_NAME.test(name)) return 'Start with a letter and use only letters, numbers, or underscores.';
    if (!fieldPath(name)) return 'This field name is reserved.';
    return '';
  }

  function newField() {
    if (locked || block.binding || atLimit || !compatibleTypes.has(typeSelect.value)) return null;
    const name = nameInput.value.trim();
    const title = titleInput.value.trim();
    if (!title || fieldNameIssue(name)) return null;
    return { name, title, type: typeSelect.value, bindBlockId: block.id };
  }

  const bind = createChromeButton(doc, 'Fill this block', () => {
    if (canBind()) onBind(block.id, fieldSelect.value);
  });
  const unbind = createChromeButton(doc, 'Stop filling this block', () => {
    if (!locked && block.binding) onUnbind(block.id);
  });
  const create = createChromeButton(doc, 'Add field and fill this block', () => {
    const request = newField();
    if (!request) return;
    submittedName = request.name;
    onCreateField(request);
  });
  panel.querySelector('[data-slot="agility-binding-actions"]').append(bind.host, unbind.host);
  const row = doc.createElement('div');
  const titleHint = doc.createElement('div');
  titleHint.id = `agility-title-${++titleHints}`;
  titleHint.setAttribute('role', 'status');
  row.append(create.host, titleHint);
  creation.append(row, limitHint);

  function syncActions() {
    bind.setDisabled(!canBind());
    unbind.setDisabled(locked || !block.binding);
    create.setDisabled(!newField());
    const issue = fieldNameIssue(nameInput.value.trim());
    const note = !titleInput.disabled && !issue && !titleInput.value.trim()
      ? 'Add a field title to add this field.' : '';
    if (titleHint.textContent !== note) titleHint.textContent = note;
    if (note) create.slot.setAttribute('aria-describedby', titleHint.id);
    else create.slot.removeAttribute('aria-describedby');
    const message = issue || NAME_REQUIRED;
    if (nameError.textContent !== message) nameError.textContent = message;
    nameField.toggleAttribute('invalid', !nameInput.disabled && Boolean(nameInput.value && issue));
  }

  // BarkUI reports a select change before committing its value.
  fieldSelect.addEventListener('valuechange', () => queueMicrotask(syncActions));
  typeSelect.addEventListener('valuechange', () => queueMicrotask(syncActions));
  nameInput.addEventListener('input', syncActions);
  titleInput.addEventListener('input', syncActions);

  /** @param {BindingState} state */
  function sync({ block: next, fields = [], readOnly = false }) {
    const changedBlock = next?.id !== block?.id;
    const changedBinding = (next?.binding || null) !== (block?.binding || null);
    block = next;
    locked = readOnly || !block;
    panel.hidden = !block;
    const labels = fieldLabels(fields);
    const boundName = block?.binding || '';
    const title = boundName ? fieldTitle(boundName, fields) : '';
    const label = labels.get(boundName) ?? title;
    // A name that ends a sentence drops its full stop before the dash.
    const name = withoutStop(block?.label ?? '');
    const parts = !block ? ['', '', ''] : boundName ? [name, ' — filled from', ` ${label}`]
      : [name, '', ' — not filled from a field'];
    parts.forEach((text, index) => {
      const part = summary.children[index];
      const wrapPath = index === 2 && label === boundName && title === boundName && boundName.includes('.');
      if (part.textContent !== text || Boolean(part.firstElementChild) !== wrapPath) {
        part.replaceChildren(wrapPath ? fieldPathText(doc, text) : text);
      }
    });
    // The hover names the field as the author named it, whole where the line cuts it short.
    if (boundName) summary.children[2].setAttribute('title', title);
    else summary.children[2].removeAttribute('title');

    fieldNames = new Set(fields.map(({ name }) => name).filter((name) => name?.trim()));
    atLimit = fields.length >= MAX_DOC_FIELDS;
    limitHint.hidden = !atLimit;
    compatibleTypes = new Set(block?.compatibleTypes ?? []);
    const focusWasInCreation = creation.contains(doc.activeElement);
    creation.hidden = Boolean(boundName) || !compatibleTypes.size;
    const fieldsForBlock = fields.filter(({ name, type }) => fieldNames.has(name) && compatibleTypes.has(type));
    compatibleNames = new Set(fieldsForBlock.map(({ name }) => name));
    picker.hidden = !compatibleNames.size;
    bind.host.hidden = picker.hidden;
    if (!changedBlock && !boundName && unbind.host.contains(doc.activeElement)) summary.focus();
    unbind.host.hidden = !boundName;
    const field = changedBlock || changedBinding ? block?.binding : fieldSelect.value;
    const type = changedBlock ? null : typeSelect.value;

    syncSelect(fieldSelect, fieldsForBlock.map(({ name }) => ({ value: name, label: labels.get(name) })),
      compatibleNames.has(field) ? field : null, locked, changedBlock);
    const creationLocked = locked || atLimit || creation.hidden;
    syncSelect(typeSelect, [...compatibleTypes].map((value) => ({ value, label: fieldTypeName(value) })),
      compatibleTypes.has(type) ? type : [...compatibleTypes][0] ?? null, creationLocked, changedBlock);

    const created = submittedName && fieldNames.has(submittedName);
    if (changedBlock || (created && nameInput.value.trim() === submittedName)) {
      nameInput.value = '';
      titleInput.value = '';
    }
    if (changedBlock || created) submittedName = null;
    nameInput.disabled = creationLocked;
    titleInput.disabled = nameInput.disabled;
    syncActions();
    if (boundName && focusWasInCreation) (locked ? summary : unbind.slot).focus();
  }

  return { panel, sync };
}
