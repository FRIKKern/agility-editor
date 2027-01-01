import { shortLabel } from '../model/block-name.js';
import { boundField, boundSlots, displayBlock, fieldTitle } from '../model/bound-display.js';
import { fieldGone, NO_LONGER } from '../model/missing-field.js';
import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';

export function inspectorBinding(block, keys, fields, values) {
  const bound = boundSlots(block, keys, values);
  return { field: boundField(block), bound, shown: bound.size ? displayBlock(block, values, fields) : block };
}

const BOUND_START = 'Filled from ';
const BOUND_END = '. Stop filling this block to edit these words here.';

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
  const text = field ? start + label + close + end : hint;
  if (note.textContent !== text || Boolean(note.firstElementChild) !== wrapPath) {
    if (wrapPath) note.replaceChildren(start, fieldPathText(note.ownerDocument, field), close + end);
    else note.textContent = text;
  }
  if (label !== title) note.title = BOUND_START + title + end;
  else if (note.title) note.removeAttribute('title');
  note.hidden = !text;
}

/** `applying`: the panel is in the middle of an apply. `drawn`: rows are made again from what is stored in this part of
 * the block.
 * @typedef {{ refresh: () => void, submit?: () => boolean, applying?: () => boolean, onShowBinding?: () => void,
 * drawn?: (part: string) => void,
 * watchInput?: (input: HTMLInputElement | HTMLTextAreaElement) => void }} InspectorOptions */

/** @param {Document} doc @param {string} name @param {string} label @param {InspectorOptions} options
 * @param {{ type?: 'number', multiline?: boolean, binding?: boolean }} [settings] */
export function inspectorField(doc, name, label, { refresh, onShowBinding, watchInput }, settings = {}) {
  const box = settings.multiline
    ? '<ui-textarea><textarea data-slot="textarea" aria-label="Content" rows="2"></textarea></ui-textarea>'
    : '<ui-input><input data-slot="input"></ui-input>';
  // The error starts with words and is never emptied: BarkUI writes its own in one that is found empty, from then on.
  const markup = `<ui-field data-slot="field"><ui-field-label data-slot="field-label"></ui-field-label>${box}
    <ui-field-description data-slot="field-description" hidden></ui-field-description>
    <ui-field-error data-slot="field-error" hidden>Check this field.</ui-field-error></ui-field>`;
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
    field.appendChild(doc.createElement('div')).append(binding.host);
  }
  fillField(field);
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
      if (message && error.textContent !== message) error.textContent = message;
      error.hidden = !message;
      field.toggleAttribute('invalid', Boolean(message));
      input.toggleAttribute('data-invalid', Boolean(message));
      return Number(Boolean(message));
    },
  };
}

// The author's own words get the width of the panel. A setting has its name beside its value, with room below
// both for hints, binding actions and errors. Only the line changes this arrangement (panel-line-fields.js).
const SETTINGS = new Set(['level', 'anchor', 'src', 'href', 'form-submit', 'list-start']);
const TITLES = new Set(['heading', 'title', 'form-title', 'metricFigure']);
const COLUMN = '15rem';

/** @param {HTMLElement} field @param {boolean} [number] one of Layout's four numbers */
export function fillField(field, number = false) {
  const input = /** @type {HTMLInputElement} */ (field.querySelector('input, textarea, [data-slot=select-trigger]'));
  const label = /** @type {HTMLElement} */ (field.querySelector('ui-field-label'));
  const row = number || SETTINGS.has(input.name) || input.dataset.slot === 'select-trigger';
  const title = TITLES.has(input.name);
  field.style.setProperty('--bark-field-width', '100%');
  Object.assign(field.style, { minInlineSize: '0', maxInlineSize: 'none', gap: '.25rem .5rem' });
  for (const box of field.querySelectorAll('ui-input, ui-textarea, ui-select')) {
    Object.assign(/** @type {HTMLElement} */ (box).style, { inlineSize: '100%', minInlineSize: '0' });
  }
  Object.assign(label.style, { fontWeight: '400', fontSize: row ? '.875rem' : '.8125rem',
    color: 'var(--bark-inverse-muted-pressed, var(--ui-foreground))' });
  Object.assign(input.style, { inlineSize: '100%', minInlineSize: '0', paddingInline: '.5rem',
    fontSize: title ? '1.125rem' : row ? '.875rem' : '.9375rem' });
  if (title) input.style.fontWeight = '600';
  // Keep the picture's fields in their group so the closed line can still take Alt text alone.
  if (input.name === 'alt' || input.name === 'caption') field.style.flex = `1 1 ${COLUMN}`;
  if (!row) return;
  const width = number ? 'min(53%,5.25rem)' : 'min(38%,6.25rem)';
  Object.assign(field.style, { display: 'grid', alignItems: 'center', gridTemplateColumns: width + ' minmax(0,1fr)' });
  for (const extra of field.querySelectorAll(':scope > :not(ui-field-label, ui-input, ui-textarea, ui-select)')) {
    /** @type {HTMLElement} */ (extra).style.gridColumn = '1/-1';
  }
  if (number) Object.assign(field.style, { flex: '1 1 9rem', minInlineSize: 'min(100%,9rem)' });
}

/** As many columns as there is room for: a list's items and a form's fields. */
export const COLUMNS = `display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,${COLUMN}),1fr))`;
const GAP = 'gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';

/** @param {Document} doc @param {string} kind */
export function inspectorGroup(doc, kind) {
  const node = doc.createElement('div');
  node.dataset.blockType = kind;
  node.hidden = true;
  const stack = node.appendChild(doc.createElement('div'));
  stack.style.cssText = `flex:1 1 100%;min-inline-size:0;display:grid;grid-template-columns:minmax(0,1fr);${GAP}`;
  return { node, stack };
}
