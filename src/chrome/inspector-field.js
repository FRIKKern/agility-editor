import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';

const BOUND_START = 'Bound to ';
const BOUND_END = '. Unbind it to edit these words here.';

/** @param {HTMLInputElement | HTMLTextAreaElement} input @param {boolean} locked @param {boolean} viewOnly */
export function setReadOnly(input, locked, viewOnly) {
  input.readOnly = locked;
  // UI SDK sets its read-only marker at mount, so update it when the editor lock changes.
  input.toggleAttribute('data-readonly', locked);
  const foreground = viewOnly ? 'var(--ui-muted-foreground)' : '';
  input.style.setProperty(`--bark-${input.dataset.slot}-fg`, foreground);
}

/** `field` is the name an author reads: the field's title, or its path when it has none.
 * @param {HTMLElement} note @param {string} field @param {string} hint @param {string} [end] */
export function bindingNote(note, field, hint = '', end = BOUND_END) {
  const text = field ? BOUND_START + field + end : hint;
  if (note.textContent !== text) {
    // A path may break after a dot; a title is words and wraps on its own.
    if (field.includes('.') && !/\s/.test(field)) {
      note.replaceChildren(BOUND_START, fieldPathText(note.ownerDocument, field), end);
    } else note.textContent = text;
  }
  note.hidden = !text;
}

/** @typedef {{ refresh: () => void, onShowBinding?: () => void }} InspectorOptions */

/** @param {Document} doc @param {string} name @param {string} label @param {InspectorOptions} options
 * @param {{ type?: 'number', multiline?: boolean, binding?: boolean }} [settings] */
export function inspectorField(doc, name, label, { refresh, onShowBinding }, settings = {}) {
  const box = settings.multiline
    ? '<ui-textarea><textarea data-slot="textarea" aria-label="Content" rows="2"></textarea></ui-textarea>'
    : '<ui-input><input data-slot="input"></ui-input>';
  const markup = `<ui-field data-slot="field"><ui-field-label data-slot="field-label"></ui-field-label>${box}
    <ui-field-description data-slot="field-description" hidden></ui-field-description>
    <ui-field-error data-slot="field-error" hidden></ui-field-error></ui-field>`;
  const parsed = new doc.defaultView.DOMParser().parseFromString(markup, 'text/html');
  const field = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const title = field.querySelector('ui-field-label');
  const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (field.querySelector('input, textarea'));
  const note = /** @type {HTMLElement} */ (field.querySelector('ui-field-description'));
  const error = /** @type {HTMLElement} */ (field.querySelector('ui-field-error'));
  input.name = name;
  if (settings.type) input.setAttribute('type', settings.type);
  function nameField(label) {
    title.textContent = label;
    input.setAttribute('aria-label', label);
  }
  nameField(label);
  input.addEventListener('input', refresh);
  const binding = settings.binding && onShowBinding && createChromeButton(doc, 'Show field binding', onShowBinding);
  if (binding) {
    Object.assign(binding.slot.dataset, { variant: 'ghost', size: 'sm' });
    field.appendChild(doc.createElement('div')).append(binding.host);
  }
  return {
    field, input, nameField,
    lock(/** @type {boolean} */ locked, /** @type {string} */ bound = '', /** @type {string} */ hint = '') {
      setReadOnly(input, locked || Boolean(bound || hint), Boolean(bound || hint));
      bindingNote(note, bound, hint);
      if (binding) {
        binding.host.hidden = !bound;
        binding.setDisabled(!bound);
      }
    },
    issue(/** @type {string} */ message) {
      if (error.textContent !== message) error.textContent = message;
      error.hidden = !message;
      field.toggleAttribute('invalid', Boolean(message));
      input.toggleAttribute('data-invalid', Boolean(message));
      return Number(Boolean(message));
    },
  };
}

/** @param {Document} doc @param {string} kind */
export function inspectorGroup(doc, kind) {
  const node = doc.createElement('div');
  node.dataset.blockType = kind;
  node.hidden = true;
  const stack = node.appendChild(doc.createElement('div'));
  stack.style.cssText = 'display:grid;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';
  return { node, stack };
}
