// The boxes of the "Edit paragraph" form (paragraph-editor.js), before anything is written in them.
import { COMPOSING, markComposing } from '../canvas/composing.js';

export const composing = (/** @type {Element} */ form) => form.querySelector(`[${COMPOSING}]`);

/** What the form says when its paragraph is another than the one its words were written on. */
export const PASSED = 'The paragraph has changed. Applying this puts these words in its place.';

/** @param {Document} doc @param {string} label of the box for the words */
export function formParts(doc, label) {
  const form = doc.createElement('div');
  form.setAttribute('role', 'group');
  form.setAttribute('aria-label', 'Edit paragraph');
  form.style.cssText = 'display:grid;gap:.35rem;min-width:0;position:relative;z-index:1';
  const markup = '<ui-textarea aria-label="Paragraph text"><textarea data-slot="textarea"></textarea></ui-textarea>'
    + '<ui-input aria-label="Link URL"><input data-slot="input" type="url"></ui-input>';
  const parts = doc.importNode(new DOMParser().parseFromString(markup, 'text/html').body, true);
  const input = parts.querySelector('textarea'), link = parts.querySelector('input');
  input.setAttribute('aria-label', label);
  input.style.cssText = 'font:inherit;width:100%;box-sizing:border-box;min-height:5em';
  link.type = 'url';
  link.placeholder = 'https://…';
  link.setAttribute('aria-label', 'Link URL');
  link.style.minWidth = '0';
  for (const box of [input, link]) markComposing(box);
  const note = doc.createElement('span');
  note.setAttribute('role', 'status');
  return { form, input, link, note };
}
