import { MARKUP } from './binding-markup.js';
import { fieldTypeName } from '../model/block-type-name.js';
import { fieldTitle } from '../model/bound-display.js';
import { MAX_DOC_FIELDS } from '../model/doc-fields.js';
import { fieldGone, goneWords } from '../model/missing-field.js';
import { withoutStop } from '../model/short-label.js';
import { fieldQuestion } from './binding-question.js';
import { syncSelect } from './binding-select.js';
import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';
import { NAME_REQUIRED, createTakenPick, fieldLabels, fieldNameIssue, limitLine } from './field-name-words.js';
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
 *   kept?: ReturnType<typeof import('./binding-kept.js').keptFields>,
 * }} options `kept`: keeps a new field that isn't added for its block
 */
export function createBindingPanel(doc, { onBind, onUnbind, onCreateField, onAddBack, kept }) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const summary = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-current-binding"]'));
  const [fieldSelect, typeSelect] = /** @type {NodeListOf<SelectPart>} */ (panel.querySelectorAll('ui-select'));
  const picker = /** @type {HTMLElement} */ (fieldSelect.closest('ui-field'));
  const [nameInput, titleInput] = panel.querySelectorAll('input');
  const nameField = nameInput.closest('ui-field');
  const nameError = nameField.querySelector('ui-field-error');
  const creation = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-field-creation"]'));
  const limitHint = limitLine(doc);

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

  /** What stands in a new field's boxes. @returns {import('./binding-kept.js').NewField | null} */
  function typed() {
    const type = typeSelect.hasAttribute('data-picked') ? typeSelect.value ?? '' : '';
    const { value: name } = nameInput, { value: title } = titleInput;
    if (!block || !(name.trim() || title.trim() || type)) return null;
    return { id: block.id, label: block.label, name, title, type };
  }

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
    const note = !titleInput.disabled && !atLimit && !issue && !titleInput.value.trim()
      ? 'Add a field title to add this field.' : '';
    if (titleHint.textContent !== note) titleHint.textContent = note;
    if (note) create.slot.setAttribute('aria-describedby', titleHint.id);
    else create.slot.removeAttribute('aria-describedby');
    const message = issue || NAME_REQUIRED;
    if (nameError.textContent !== message) nameError.textContent = message;
    nameField.toggleAttribute('invalid', !nameInput.disabled && Boolean(nameInput.value && issue));
    taken.offer(nameField.hasAttribute('invalid') && fieldNames.has(name) ? offered(name) : '');
    kept?.mark(typed());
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
    if (!stands || readOnly || changedBlock || changedBinding
      || !fields.some(({ name }) => name === question.about())) question.clear();
    // The list has the field for a moment also when it is refused.
    const created = submittedName && !changedBlock && next?.binding === submittedName;
    const from = block?.id, stood = created && nameInput.value.trim() === submittedName ? null : typed();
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
    const own = kept ? kept.turn(from, stood, block?.id) : changedBlock ? null : stood;
    const anew = changedBlock || own !== stood;
    const type = anew ? suggestion?.type : typeSelect.value;

    syncSelect(fieldSelect, fieldsForBlock.map(({ name }) => ({ value: name, label: labels.get(name) })),
      compatibleNames.has(field) ? field : null, locked, changedBlock);
    const shut = locked || creation.hidden, creationLocked = shut || atLimit;
    const given = compatibleTypes.has(type) ? type : [...compatibleTypes][0] ?? null;
    if (anew || !typeSelect.hasAttribute('data-picked')) givenType = given;
    syncSelect(typeSelect, [...compatibleTypes].map((value) => ({ value, label: fieldTypeName(value) })),
      anew && compatibleTypes.has(own?.type) ? own.type : given, creationLocked, changedBlock);

    if (anew || (created && !own)) {
      nameInput.value = own?.name ?? '';
      titleInput.value = own?.title ?? '';
    }
    if (changedBlock || created) submittedName = null;
    nameInput.placeholder = suggestion?.name ?? '';
    titleInput.placeholder = suggestion?.title ?? '';
    propose.host.hidden = !suggestion;
    propose.slot.textContent = suggestion ? `Use “${suggestion.title}”` : '';
    propose.setDisabled(creationLocked || !suggestion);
    // At the limit they stay open while they hold words: the author must be able to empty them.
    nameInput.disabled = titleInput.disabled = shut
      || (atLimit && !(nameInput.value.trim() || titleInput.value.trim()));
    syncActions();
    if (boundName && focusWasInCreation) (locked ? summary : unbind.slot).focus();
  }

  const question = fieldQuestion(doc, panel, creation, { picked: () => fieldSelect.value, locked: () => locked,
    back: () => { if (!block?.binding) bind.slot.focus(); } });
  return { panel, sync, confirmField: question.confirmField, error: question.error };
}
