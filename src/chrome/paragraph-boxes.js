// The two boxes of the "Edit paragraph" form (paragraph-editor.js): the words, and the address for Apply link.
import { COMPOSING, markComposing } from '../canvas/composing.js';
import { barPress } from './lent-undo.js';
import { mountUndoKeys } from './undo-keys.js';

/** Undo and Redo on the form's buttons, as the bar takes them. Both boxes keep their own. Without a bar the keys are
 * left to the app. @param {Element} editor @param {HTMLElement} form */
export function formUndoKeys(editor, form) {
  mountUndoKeys(form, () => barPress(editor)?.('undo', true), () => barPress(editor)?.('redo', true),
    () => Boolean(barPress(editor)));
}

const MARKUP = '<ui-textarea aria-label="Paragraph text"><textarea data-slot="textarea"></textarea></ui-textarea>'
  + '<ui-input aria-label="Link URL"><input data-slot="input" type="url"></ui-input>';

/** The box a letter is being composed in. @param {Element} form */
export const composing = (form) => form.querySelector(`[${COMPOSING}]`);

/** @param {Document} doc @param {string} label what the words are called */
export function formBoxes(doc, label) {
  const parts = doc.importNode(new DOMParser().parseFromString(MARKUP, 'text/html').body, true);
  const input = /** @type {HTMLTextAreaElement} */ (parts.querySelector('textarea'));
  const link = /** @type {HTMLInputElement} */ (parts.querySelector('input'));
  input.setAttribute('aria-label', label);
  input.style.cssText = 'font:inherit;width:100%;box-sizing:border-box;min-height:5em';
  link.type = 'url';
  link.placeholder = 'https://…';
  link.setAttribute('aria-label', 'Link URL');
  link.style.minWidth = '0';
  for (const box of [input, link]) markComposing(box);
  return { input, link };
}
