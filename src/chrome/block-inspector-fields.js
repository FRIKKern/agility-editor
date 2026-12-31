// The fields of the panel's form, by the kind of block they are for (block-inspector-markup.js).
import { createChromeButton } from './button.js';
import { setInspectorTextDirection } from './inspector-field.js';

/** @param {Document} doc @param {Element} panel @param {(() => void) | undefined} onShowBinding
 * @param {(draft: any) => ReturnType<typeof import('./block-inspector-image.js').createInspectorImage>} image */
export const inspectorFields = (doc, panel, onShowBinding, image) =>
  [...panel.querySelectorAll('div[data-block-type]')].map((node) => {
    const fields = [...node.querySelectorAll('ui-field')].map((/** @type {HTMLElement} */ field) => {
      const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (field.querySelector('input, textarea'));
      setInspectorTextDirection(input);
      const error = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-error'));
      const note = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-description'));
      const hint = note?.textContent ?? '';
      const key = input.name;
      const show = onShowBinding && note ? createChromeButton(doc, 'Show document field', onShowBinding) : null;
      if (show) show.host.hidden = true;
      return { field, input, error, note, hint, show, key, bound: false, rich: false, source: '', baseline: '',
        image: /** @type {ReturnType<typeof image> | undefined} */ (undefined) };
    });
    // The picture first: it adds its notes to the other fields, and the way to the document's field comes after them.
    const picture = fields.filter(({ key }) => key === 'src');
    for (const draft of [...picture, ...fields.filter(({ key }) => key !== 'src')]) {
      if (draft.show) draft.field.appendChild(doc.createElement('div')).append(draft.show.host);
      if (draft.key === 'src') draft.image = image(draft);
    }
    return { node: /** @type {HTMLDivElement} */ (node), type: node.getAttribute('data-block-type'), fields };
  });
