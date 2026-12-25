import { MARKUP } from './binding-markup.js';
import { fieldTypeName } from '../model/block-type-name.js';
import { fieldTitle } from '../model/bound-display.js';
import { MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { fieldGone, goneWords } from '../model/missing-field.js';
import { withoutStop } from '../model/short-label.js';
import { syncSelect } from './binding-select.js';
import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';
import { NAME_REQUIRED, createTakenPick, fieldLabels, fieldNameIssue } from './field-name-words.js';
let titleHints = 0;

/** @typedef {import('./binding-select.js').SelectPart} SelectPart */
/** @typedef {{ name: string, title?: string, type: string }} Field */
/** @typedef {{ id: string, label: string, binding?: string | null, compatibleTypes: string[],
 * suggestion?: Field }} Block */
/** `stands`: nobody did anything, so a question stays.
 * @typedef {{ block: Block | null, fields?: Field[], readOnly?: boolean, stands?: boolean }} BindingState */
/** @typedef {{ name: string, title: string, type: string, bindBlockId: string }} FieldRequest */

/**
 * Builds a controlled inspector. The host supplies schema compatibility and applies requests through callbacks.
 * @param {Document} doc
 * @param {{
 *   onBind: (blockId: string, fieldName: string) => void,
 *   onUnbind: (blockId: string) => void,
 *   onCreateField: (request: FieldRequest) => void, onAddBack?: (blockId: string, fieldName: string) => void,
 * }} options
 */
export function createBindingPanel(doc, { onBind, onUnbind, onCreateField, onAddBack }) {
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
  let locked = true, gone = false;
  let atLimit = false;
  let fieldNames = new Set();
  let labels = new Map();
  let compatibleNames = new Set();
  let compatibleTypes = new Set();
  /** @type {string | null} */ let submittedName = null;
  /** The type a new field gets unless the author picks another. @type {string | null} */ let givenType = null;

  function canBind() {
    return !locked && compatibleNames.has(fieldSelect.value) && fieldSelect.value !== block.binding;
  }

  /** @param {string} name Document field's label for it, when it offers it for this block */
  const offered = (name) => (compatibleNames.has(name) ? labels.get(name) : '');
  const issueOf = (/** @type {string} */ name) => fieldNameIssue(name, fieldNames, offered(name));

  function newField() {
    if (locked || block.binding || atLimit || !compatibleTypes.has(typeSelect.value)) return null;
    const name = nameInput.value.trim();
    const title = titleInput.value.trim();
    if (!title || issueOf(name)) return null;
    return { name, title, type: typeSelect.value, bindBlockId: block.id };
  }

  const bind = createChromeButton(doc, 'Fill this block', () => {
    if (canBind()) onBind(block.id, fieldSelect.value);
  });
  const addBack = createChromeButton(doc, 'Add field back', () => {
    if (!locked && gone) onAddBack?.(block.id, block.binding);
  });
  const unbind = createChromeButton(doc, 'Stop filling this block', () => {
    if (!locked && block.binding) onUnbind(block.id);
  });
  // Picked, the taken name has done its work: the box empties, so its error and this button go.
  const taken = createTakenPick(doc, nameField, () => {
    syncSelect(fieldSelect, fieldSelect.items, nameInput.value.trim(), locked, false);
    nameInput.value = '';
    syncActions();
    bind.slot.focus();
  });
  const create = createChromeButton(doc, 'Add field and fill this block', () => {
    const request = newField();
    if (!request) return;
    submittedName = request.name;
    onCreateField(request);
  });
  panel.querySelector('[data-slot="agility-binding-actions"]').append(addBack.host, bind.host, unbind.host);
  const row = doc.createElement('div');
  const titleHint = doc.createElement('div');
  titleHint.id = `agility-title-${++titleHints}`;
  titleHint.setAttribute('role', 'status');
  row.append(create.host, titleHint);
  const propose = createChromeButton(doc, 'Use suggested field', () => {
    const field = block?.suggestion;
    if (!field || locked) return;
    nameInput.value = field.name;
    titleInput.value = field.title;
    syncSelect(typeSelect, typeSelect.items, field.type, false, false);
    syncActions();
  }, true);
  creation.append(propose.host);
  creation.append(row, limitHint);

  function syncActions() {
    bind.setDisabled(!canBind());
    unbind.setDisabled(locked || !block.binding);
    addBack.setDisabled(locked);
    create.setDisabled(!newField());
    typeSelect.toggleAttribute('data-picked', !creation.hidden && typeSelect.value !== givenType);
    const name = nameInput.value.trim(), issue = issueOf(name);
    const note = !titleInput.disabled && !issue && !titleInput.value.trim()
      ? 'Add a field title to add this field.' : '';
    if (titleHint.textContent !== note) titleHint.textContent = note;
    if (note) create.slot.setAttribute('aria-describedby', titleHint.id);
    else create.slot.removeAttribute('aria-describedby');
    const message = issue || NAME_REQUIRED;
    if (nameError.textContent !== message) nameError.textContent = message;
    nameField.toggleAttribute('invalid', !nameInput.disabled && Boolean(nameInput.value && issue));
    taken.offer(nameField.hasAttribute('invalid') && fieldNames.has(name) ? offered(name) : '');
  }

  // BarkUI reports a select change before committing its value.
  fieldSelect.addEventListener('valuechange', () => queueMicrotask(syncActions));
  typeSelect.addEventListener('valuechange', () => queueMicrotask(syncActions));
  nameInput.addEventListener('input', syncActions);
  titleInput.addEventListener('input', syncActions);

  /** @param {BindingState} state */
  function sync({ block: next, fields: list, readOnly = false, stands = false }) {
    const fields = list ?? [];
    const changedBlock = next?.id !== block?.id;
    const changedBinding = (next?.binding || null) !== (block?.binding || null);
    if (!stands || readOnly || changedBlock || changedBinding || !fields.some(({ name }) => name === asked)) {
      choice.replaceChildren();
      note.textContent = '';
    }
    block = next;
    locked = readOnly || !block;
    panel.hidden = !block;
    labels = fieldLabels(fields);
    const boundName = block?.binding || '';
    const title = boundName ? fieldTitle(boundName, fields) : '';
    const label = labels.get(boundName) ?? title;
    // A name that ends a sentence drops its full stop before the dash.
    const name = withoutStop(block?.label ?? '');
    // Only a list the host gave can lack the field.
    gone = Boolean(boundName) && fieldGone(boundName, list);
    const parts = !block ? ['', '', ''] : gone ? [goneWords(boundName), '', '']
      : boundName ? [name, ' — filled from', ` ${label}`] : [name, '', ' — not filled from a field'];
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
    const left = !boundName ? unbind.host : !gone && addBack.host;
    if (!changedBlock && left && left.contains(doc.activeElement)) summary.focus();
    unbind.host.hidden = !boundName;
    addBack.host.hidden = !gone;
    // Its name says which field, as its words do.
    const back = gone ? `Add field “${boundName}” back` : 'Add field back';
    if (addBack.slot.textContent !== back) addBack.slot.textContent = back;
    addBack.host.setAttribute('aria-label', back);
    const field = changedBlock || changedBinding ? block?.binding : fieldSelect.value;
    const suggestion = block?.suggestion;
    const type = changedBlock ? suggestion?.type : typeSelect.value;

    syncSelect(fieldSelect, fieldsForBlock.map(({ name }) => ({ value: name, label: labels.get(name) })),
      compatibleNames.has(field) ? field : null, locked, changedBlock);
    const creationLocked = locked || atLimit || creation.hidden;
    syncSelect(typeSelect, [...compatibleTypes].map((value) => ({ value, label: fieldTypeName(value) })),
      compatibleTypes.has(type) ? type : [...compatibleTypes][0] ?? null, creationLocked, changedBlock);

    if (changedBlock || !typeSelect.hasAttribute('data-picked')) givenType = typeSelect.value;

    const created = submittedName && fieldNames.has(submittedName);
    if (changedBlock || (created && nameInput.value.trim() === submittedName)) {
      nameInput.value = '';
      titleInput.value = '';
    }
    if (changedBlock || created) submittedName = null;
    nameInput.placeholder = suggestion?.name ?? '';
    titleInput.placeholder = suggestion?.title ?? '';
    propose.host.hidden = !suggestion;
    propose.slot.textContent = suggestion ? `Use “${suggestion.title}”` : '';
    propose.setDisabled(creationLocked || !suggestion);
    nameInput.disabled = creationLocked;
    titleInput.disabled = nameInput.disabled;
    syncActions();
    if (boundName && focusWasInCreation) (locked ? summary : unbind.slot).focus();
  }

  const choice = doc.createElement('div'), note = doc.createElement('p');
  choice.setAttribute('role', 'group');
  choice.setAttribute('aria-label', 'Existing field content');
  note.setAttribute('role', 'status');
  panel.insertBefore(choice, creation);
  panel.append(note);
  /** The field that is asked about. */ let asked = '';
  function confirmField(title, apply) {
    const prompt = doc.createElement('p');
    prompt.dataset.slot = 'agility-asks'; // save-again.js waits for it.
    asked = fieldSelect.value;
    prompt.textContent = `“${title}” already has content. Overwriting changes every block using it.`;
    choice.replaceChildren(prompt);
    for (const [label, value] of [['Keep existing value', false], ['Overwrite with this block', true],
      ['Cancel', null]]) {
      const option = createChromeButton(doc, String(label), () => {
        choice.replaceChildren();
        if (value !== null && !locked) apply(value);
        if (!block?.binding) bind.slot.focus();
      }, true);
      option.setDisabled(false);
      choice.append(option.host);
    }
    choice.querySelector('span')?.focus();
  }
  return { panel, sync, confirmField, error(message) { note.textContent = message; } };
}
