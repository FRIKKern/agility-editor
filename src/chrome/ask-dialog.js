// A question before something that can't be taken back, in BarkUI's modal dialog. It takes focus. Escape and Cancel
// close it with nothing changed.
import { BUTTON_WRAP } from './button.js';
import { keepFocusInView } from './focus-in-view.js';

/** @param {Document} doc @param {string} tag @param {Record<string, string>} attrs @param {(Node | string)[]} kids */
export function make(doc, tag, attrs = {}, ...kids) {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...kids);
  return node;
}

/** @param {Document} doc @param {string} label @param {Record<string, string>} [more] */
export const plainButton = (doc, label, more = {}) =>
  make(doc, 'button', { type: 'button', 'data-slot': 'button', style: BUTTON_WRAP, ...more }, label);

/** `answered` hears `value` for yes and '' for no. Whoever asks places the dialog in the page, and focus afterwards.
 * @param {Document} doc @param {string} title @param {string} yes the button that goes on @param {string} value
 * @param {(value: string) => void} answered */
export function askDialog(doc, title, yes, value, answered) {
  const close = (/** @type {string} */ label, /** @type {Record<string, string>} */ how, look = {}) =>
    make(doc, 'ui-dialog-close', how, make(doc, 'ui-button', {}, plainButton(doc, label, look)));
  const words = make(doc, 'ui-dialog-description', { 'data-slot': 'dialog-description' });
  const dialog = /** @type {HTMLElement & { open?: boolean }} */ (make(doc, 'ui-dialog', { 'data-slot': 'dialog' },
    make(doc, 'ui-dialog-backdrop', { 'data-slot': 'dialog-backdrop', hidden: '' }),
    make(doc, 'ui-dialog-content', { 'data-slot': 'dialog-content', 'final-focus': 'none', hidden: '' },
      make(doc, 'ui-dialog-title', { 'data-slot': 'dialog-title' }, title), words,
      make(doc, 'div', { 'data-dialog-actions': '' }, close('Cancel', {}),
        close(yes, { value }, { 'data-variant': 'destructive' })))));
  keepFocusInView(dialog);
  dialog.addEventListener('openchange', (event) => {
    const detail = /** @type {CustomEvent} */ (event).detail ?? {};
    if (detail.value === false) answered(detail.returnValue === value ? value : '');
  });
  return { dialog, ask(/** @type {string} */ text) { words.textContent = text; dialog.open = true; } };
}
