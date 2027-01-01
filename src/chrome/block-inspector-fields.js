// The fields of the panel's form, by the kind of block they are for (block-inspector-markup.js).
import { createChromeButton } from './button.js';
import { setInspectorTextDirection } from './inspector-field.js';

/** @param {Document} doc @param {Element} panel @param {(() => void) | undefined} onShowBinding
 * @param {(draft: any) => ReturnType<typeof import('./block-inspector-image.js').createInspectorImage>} image */
export const inspectorFields = (doc, panel, onShowBinding, image) =>
  [...panel.querySelectorAll('div[data-block-type]')].map((node) => ({
    node: /** @type {HTMLDivElement} */ (node),
    type: node.getAttribute('data-block-type'),
    fields: [...node.querySelectorAll('ui-field')].map((/** @type {HTMLElement} */ field) => {
      const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (field.querySelector('input, textarea'));
      setInspectorTextDirection(input);
      const error = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-error'));
      const note = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-description'));
      const hint = note?.textContent ?? '';
      const key = input.name;
      const show = onShowBinding && note ? createChromeButton(doc, 'Show document field', onShowBinding) : null;
      if (show) {
        show.host.hidden = true;
        field.appendChild(doc.createElement('div')).append(show.host);
      }
      const draft = { field, input, error, note, hint, show, key, bound: false, rich: false, source: '', baseline: '' };
      return Object.assign(draft, { image: key === 'src' ? image(draft) : undefined });
    }),
  }));
