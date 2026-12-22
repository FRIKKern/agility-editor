import { shortLabel } from '../model/block-name.js';
import { boundField, boundSlots, displayBlock, fieldTitle } from '../model/bound-display.js';
import { fieldGone, NO_LONGER } from '../model/missing-field.js';
import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';

export function inspectorBinding(block, keys, fields, values) {
  const bound = boundSlots(block, keys);
  return { field: boundField(block), bound, shown: bound.size ? displayBlock(block, values, fields) : block };
}

const BOUND_START = 'Filled from ';
const BOUND_END = '. Stop filling this block to edit these words here.';
// The words a field keeps are written in Fill from a field (field-words.js), where the button under this note leads.
const SHOWN_THERE = new Set(['heading', 'text', 'body', 'quote', 'metricLabel']);
const KEPT_END = '. Press Show document field to change ';

/** @param {HTMLInputElement | HTMLTextAreaElement} input */
export function setInspectorTextDirection(input) {
  if (input.type !== 'text' && input.type !== 'textarea') return;
  input.dir = 'auto';
  input.style.textAlign = 'start';
}

/** @param {HTMLInputElement | HTMLTextAreaElement} input @param {boolean} locked @param {boolean} viewOnly */
export function setReadOnly(input, locked, viewOnly) {
  input.readOnly = locked;
  // UI SDK sets its read-only marker at mount, so update it when the editor lock changes.
  input.toggleAttribute('data-readonly', locked);
  const foreground = viewOnly ? 'var(--ui-foreground)' : '';
  input.style.setProperty(`--bark-${input.dataset.slot}-fg`, foreground);
}

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

/** @param {HTMLElement} note @param {string} field @param {FieldTitles} fields
 * @param {string} hint @param {string} [end] */
export function bindingNote(note, field, fields, hint = '', end = BOUND_END) {
  const title = field ? fieldTitle(field, fields) : '';
  const wrapPath = title === field && field.includes('.');
  const label = title === field ? field : shortLabel(title);
  // A field the document's list lacks is named in quotes, as Fill from a field names it.
  const gone = Boolean(field) && fieldGone(field, fields);
  const [start, close] = gone ? [`${BOUND_START}“`, `”, ${NO_LONGER}`] : [BOUND_START, ''];
  const key = note.closest('ui-field')?.querySelector('input, textarea')?.getAttribute('name') ?? '';
  // Said for an author who has never met a field: what holds the words, by name, and the button that leads to them.
  const link = key === 'href', kept = Boolean(field) && !gone && (link || SHOWN_THERE.has(key));
  if (kept) end = KEPT_END + (link ? 'it.' : 'them.');
  const lead = !kept ? start : link ? 'This link is kept in the field ' : 'These words are kept in the field ';
  const text = field ? lead + label + close + end : hint;
  if (note.textContent !== text || Boolean(note.firstElementChild) !== wrapPath) {
    if (wrapPath) note.replaceChildren(lead, fieldPathText(note.ownerDocument, field), close + end);
    else note.textContent = text;
  }
  if (label !== title) note.title = lead + title + end;
  else if (note.title) note.removeAttribute('title');
  note.hidden = !text;
}

/** @typedef {{ refresh: () => void, submit?: () => boolean, onShowBinding?: () => void,
 * watchInput?: (input: HTMLInputElement | HTMLTextAreaElement) => void }} InspectorOptions */

/** @param {Document} doc @param {string} name @param {string} label @param {InspectorOptions} options
 * @param {{ type?: 'number', multiline?: boolean, binding?: boolean }} [settings] */
export function inspectorField(doc, name, label, { refresh, onShowBinding, watchInput }, settings = {}) {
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
  setInspectorTextDirection(input);
  function nameField(label) {
    title.textContent = label;
    input.setAttribute('aria-label', label);
  }
  nameField(label);
  input.addEventListener('input', refresh);
  watchInput?.(input);
  const binding = settings.binding && onShowBinding && createChromeButton(doc, 'Show document field', onShowBinding);
  if (binding) {
    binding.slot.dataset.size = 'sm';
    field.appendChild(doc.createElement('div')).append(binding.host);
  }
  return {
    field, input, nameField,
    /** @param {boolean} locked @param {string} bound @param {FieldTitles} [fields] @param {string} [hint] */
    lock(locked, bound = '', fields, hint = '') {
      setReadOnly(input, locked || Boolean(bound || hint), Boolean(bound || hint));
      bindingNote(note, bound, fields, hint);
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
