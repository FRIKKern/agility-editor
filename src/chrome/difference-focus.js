import { createChromeButton } from './button.js';

/** @typedef {import('./surface-parity-checks.js').Difference} Difference */
/** @typedef {'email' | 'tui'} PreviewSurface */

const FIELD = 'input[name], textarea[name]';
const LOCKED = ':disabled, [disabled], [readonly], [aria-disabled=true]';

/** @param {Document} doc @param {(panel: HTMLElement) => void} [beforeFocus] */
export function focusBinding(doc, beforeFocus) {
  const panel = doc.getElementById('field-binding');
  if (!panel) return;
  beforeFocus?.(panel);
  const choice = /** @type {HTMLElement | null} */ (panel.querySelector('[data-slot=select-trigger]'));
  if (choice && !choice.closest(`${LOCKED}, [hidden]`) && revealField(choice)) return;
  panel.tabIndex = -1;
  revealField(panel);
}

/** Fit the label and control into the scrollport after focusing it. @param {HTMLElement} target */
function revealField(target) {
  target.focus({ preventScroll: true });
  if (target.ownerDocument.activeElement !== target) return false;
  (target.closest('ui-field') ?? target).scrollIntoView?.({ block: 'center', behavior: 'instant' });
  return true;
}

/**
 * @param {Element | null | undefined} inspector @param {Difference} difference
 * @param {(parent: Element) => void} putBackIn
 */
export function focusDifference(inspector, { fix, fieldIndex = 0 }, putBackIn) {
  if (!inspector || !fix) return;
  const doc = inspector.ownerDocument;
  const fields = /** @type {HTMLElement[]} */ ([...inspector.querySelectorAll(FIELD)]);
  const field = fields.filter((input) => input.getAttribute('name') === fix && !input.closest('[hidden]'))[fieldIndex];
  const bound = field?.closest('ui-field')?.querySelector('ui-button[aria-label="Show field binding"]:not([hidden])');
  if (fix === 'binding' || bound) {
    focusBinding(doc, putBackIn);
  } else if (field && !field.matches(LOCKED)) {
    revealField(field);
  }
}

/** @param {Element} home @param {(surface: PreviewSurface) => void} onBack */
export function mountDifferenceReturn(home, onBack) {
  const doc = home.ownerDocument;
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-difference-return';
  /** @type {PreviewSurface | undefined} */ let origin;
  const back = createChromeButton(doc, '', () => { if (origin) onBack(origin); });
  back.setDisabled(false);
  row.append(back.host);

  return {
    show(/** @type {PreviewSurface} */ surface, parent = home) {
      origin = surface;
      const label = surface === 'email' ? 'Back to Email' : 'Back to Terminal';
      back.host.setAttribute('aria-label', label);
      back.slot.textContent = label;
      if (row.parentElement !== parent) parent.prepend(row);
    },
    hide() {
      origin = undefined;
      row.remove();
    },
  };
}
