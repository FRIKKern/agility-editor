import { createChromeButton } from './button.js';
import { topRoom } from './calm-bar.js';
import { itemBoxes } from './list-inspector.js';
import { openForm } from './panel-line.js';

/** @typedef {{ fix?: string, fieldIndex?: number }} FixTarget */

const FIELD = 'input[name], textarea[name]';
const LOCKED = ':disabled, [disabled], [readonly], [aria-disabled=true]';

/** @param {string | undefined} code @param {unknown} [type] */
export function fixingField(code, type) {
  if (code === 'mail-alt' || code === 'image-no-alt' || code === 'missing-alt') return 'alt';
  if (code === 'broken-anchor' || (code === 'mail-url' && type === 'action')) return 'href';
  return '';
}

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

/**
 * Fit the label and control into the scrollport after focusing it. Scroll inside the inspector first so the
 * canvas keeps its position. If the page must move as well, keep the focused control visible.
 * @param {HTMLElement} target @param {Element} [inspector]
 */
function revealField(target, inspector) {
  target.focus({ preventScroll: true });
  const doc = target.ownerDocument;
  if (doc.activeElement !== target) return false;
  const field = target.closest('ui-field') ?? target;
  const win = doc.defaultView;
  if (inspector && win) {
    if (inspector.scrollHeight > inspector.clientHeight) {
      const style = win.getComputedStyle(inspector);
      const edge = inspector.getBoundingClientRect().top + inspector.clientTop;
      const top = edge + (parseFloat(style.scrollPaddingTop) || 0);
      const bottom = edge + inspector.clientHeight - (parseFloat(style.scrollPaddingBottom) || 0);
      const box = field.getBoundingClientRect();
      const fit = box.height <= bottom - top ? box : target.getBoundingClientRect();
      const delta = fit.top < top ? fit.top - top : Math.max(0, fit.bottom - bottom);
      inspector.scrollBy({ top: delta, behavior: 'instant' });
      fitUnderReturn(inspector, field, bottom);
    }
    const { top, bottom } = target.getBoundingClientRect();
    if (top < topRoom(win) || bottom > win.innerHeight) {
      target.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    }
  } else {
    field.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  }
  return true;
}

/**
 * A sheet that scrolls pins Back to Proof over its top. The field starts just below the row, so the row never cuts
 * the field above it in half; the content above the field scrolls under the row, whole.
 * @param {Element} inspector @param {Element} field @param {number} end where the sheet's pinned actions start
 */
function fitUnderReturn(inspector, field, end) {
  const row = inspector.querySelector(':scope > [data-slot=agility-difference-return]');
  if (!row || !inspector.scrollTop) return;
  const below = row.getBoundingClientRect().bottom + 4;
  const { top, bottom } = field.getBoundingClientRect();
  // Move the field up to the row, or down from under it while it still ends above the pinned actions.
  const delta = top - below;
  if (delta > 0 || bottom - delta <= end) inspector.scrollBy({ top: delta, behavior: 'instant' });
}

/**
 * @param {Element | null | undefined} inspector @param {FixTarget} difference
 * @param {(parent: Element) => void} putBackIn
 */
export function focusDifference(inspector, { fix, fieldIndex = 0 }, putBackIn) {
  if (!inspector || !fix) return;
  const doc = inspector.ownerDocument;
  const fields = /** @type {HTMLElement[]} */ ([...inspector.querySelectorAll(FIELD)]);
  const shown = fields.filter((input) => input.getAttribute('name') === fix && !input.closest('[hidden]'));
  // For a list's item `fieldIndex` is its place on the page, and the panel's rows can differ from that.
  const boxAt = fix === 'list-item' && itemBoxes.get(shown[0]?.closest('[data-block-type]'));
  const field = boxAt ? boxAt(fieldIndex) : shown[fieldIndex];
  const bound = field?.closest('ui-field')?.querySelector('ui-button[aria-label="Show document field"]:not([hidden])');
  if (fix === 'binding' || bound) {
    focusBinding(doc, putBackIn);
  } else if (field && !field.matches(LOCKED)) {
    openForm(inspector);
    revealField(field, inspector);
  }
}

/** In the inspector it stays at the top while the fields scroll under it (index.html has its top padding). */
const PINNED = 'flex-basis:100%;position:sticky;top:-0.625rem;z-index:2;padding-block:0.25rem;'
  + 'background:var(--ui-background)';

/** @param {Element} home */
export function mountDifferenceReturn(home) {
  const doc = home.ownerDocument;
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-difference-return';
  /** @type {(() => void) | undefined} */ let onBack;
  const back = createChromeButton(doc, '', () => {
    const run = onBack;
    hide();
    run?.();
  });
  back.setDisabled(false);
  row.append(back.host);

  /** @param {() => void} [origin] */
  function hide(origin) {
    if (origin && origin !== onBack) return;
    onBack = undefined;
    row.remove();
  }

  return {
    /** @param {string} label @param {() => void} run */
    show(label, run, parent = home) {
      onBack = run;
      back.host.setAttribute('aria-label', label);
      back.slot.textContent = label;
      if (row.parentElement === parent) return;
      row.style.cssText = parent.matches('.inspector') ? PINNED : 'flex-basis:100%;margin-block-end:0.75rem';
      parent.prepend(row);
    },
    hide,
  };
}
