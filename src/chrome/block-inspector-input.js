/**
 * @template {{ ready: boolean, issues: number }} Change
 * @param {{ composing: Set<Element>, refresh: () => Change, submit: (explicit?: boolean, change?: Change) => boolean,
 *   canBlur: () => boolean }} options
 */
export function watchInspectorInput({ composing, refresh, submit, canBlur }) {
  return (/** @type {HTMLInputElement | HTMLTextAreaElement} */ input) => {
    input.addEventListener('compositionstart', () => { composing.add(input); refresh(); });
    input.addEventListener('compositionend', () => { composing.delete(input); refresh(); });
    input.addEventListener('blur', (/** @type {FocusEvent} */ event) => {
      if (!canBlur() || input.readOnly || composing.size) return;
      // List row actions continue the same draft and can replace its focused control.
      const next = /** @type {Element | null} */ (event.relatedTarget);
      if (next?.closest('[data-inspector-cancel]')) return;
      if (input.name === 'list-item' && next?.closest('ui-button, ui-checkbox')?.closest('[data-block-type=list]')) {
        return;
      }
      submit();
    });
    input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || composing.size) return;
      // The Link URL textarea keeps pasted line breaks for validation, but Enter applies it like a single line.
      const multiline = input.getAttribute('data-slot') === 'textarea' && input.name !== 'href';
      if (multiline && !event.metaKey && !event.ctrlKey) return;
      const change = refresh();
      if (input.name === 'list-item' && !change.ready && !change.issues) return;
      event.preventDefault();
      submit(false, change);
    });
  };
}
