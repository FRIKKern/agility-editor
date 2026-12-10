const PANEL = '[data-slot="agility-block-inspector"]';

/** @param {Element | null} panel @param {Element | null} target */
function rememberField(panel, target) {
  const name = target?.getAttribute('name');
  if (!panel || !name) return () => null;
  const matches = () => [...panel.querySelectorAll('input[name], textarea[name]')]
    .filter((field) => field.getAttribute('name') === name);
  const index = matches().indexOf(target);
  return () => /** @type {HTMLElement | undefined} */ (matches()[index]);
}

/** @param {{ composing: Set<Element>, refresh: () => void, submit: () => boolean, canBlur: () => boolean }} options */
export function watchInspectorInput({ composing, refresh, submit, canBlur }) {
  return (/** @type {HTMLInputElement | HTMLTextAreaElement} */ input) => {
    input.addEventListener('compositionstart', () => { composing.add(input); refresh(); });
    input.addEventListener('compositionend', () => { composing.delete(input); refresh(); });
    input.addEventListener('blur', (/** @type {FocusEvent} */ event) => {
      // Window blur leaves the input active, so switching apps leaves its draft open.
      if (input.ownerDocument.activeElement === input) return;
      if (!canBlur() || input.readOnly || composing.size) return;
      // List row actions continue the same draft and can replace its focused control.
      const next = /** @type {Element | null} */ (event.relatedTarget);
      if (next?.closest('[data-inspector-cancel]')) return;
      if (input.name === 'list-item' && next?.closest('ui-button, ui-checkbox')?.closest('[data-block-type=list]')) {
        return;
      }
      const panel = input.closest(PANEL);
      const nextField = rememberField(panel, next);
      const apply = next?.closest('[data-slot=agility-block-actions] > ui-button[aria-label=Apply]');
      const editedField = apply && rememberField(panel, input);
      if (!submit()) return;
      if (next && !next.isConnected) nextField()?.focus();
      if (apply?.hasAttribute('disabled')) {
        const after = /** @type {HTMLElement | null} */ (apply.nextElementSibling?.querySelector('[data-slot=button]'));
        (after ?? editedField?.())?.focus();
      }
    });
    input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== 'Enter' || input.readOnly) return;
      if (event.isComposing || event.keyCode === 229 || composing.size) return;
      // The Link URL textarea keeps pasted line breaks for validation, but Enter applies it like a single line.
      const multiline = input.getAttribute('data-slot') === 'textarea' && input.name !== 'href';
      // List items use plain Enter to add a row. The multiline shortcut applies the list draft.
      if ((multiline || input.name === 'list-item') && !event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      const field = rememberField(input.closest(PANEL), input);
      if (submit() && !input.isConnected) field()?.focus();
    });
  };
}
