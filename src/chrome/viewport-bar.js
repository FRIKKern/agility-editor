import { selectFrame } from '../geometry/breakpoints.js';
import { createChromeButton } from './button.js';

/** @typedef {ReturnType<typeof import('../core/copy-stress.js').synthesizeCopyStressVariants>[number]['name']} Case */
/** @typedef {'off' | Case} StressMode */
/** @typedef {{ width: number, showGuides: boolean, stress: StressMode }} ViewportState */
/** @typedef {HTMLElement & { value?: string | null }} ValuePart */
/** @typedef {ValuePart & { items: { value: string, label: string }[] }} SelectPart */

const WIDTHS = new Map([375, 430, 768, 1280, 1440].map((width) => [String(width), width]));
/** @type {Record<StressMode, string>} */
const STRESS_LABELS = {
  off: 'Off',
  'text+40%': 'Text +40%',
  'heading-3x': 'Heading ×3',
  rtl: 'Right-to-left',
  'unbroken-tokens': 'Unbroken tokens',
  missing: 'Missing values',
  empty: 'Empty values',
};

/** @param {ValuePart} part @param {string | null} value */
function syncValue(part, value) {
  if (part.getAttribute('value') !== value) {
    if (value === null) part.removeAttribute('value');
    else part.setAttribute('value', value);
  }
  if ('value' in part && part.value !== value) part.value = value;
}

/** @param {ValuePart} part @param {(value: string) => void} change */
function onCommittedValue(part, change) {
  part.addEventListener('valuechange', (event) => {
    if (event.target !== part) return;
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (typeof value !== 'string') return;
    // BarkUI emits valuechange before committing the value.
    queueMicrotask(() => {
      if (!event.defaultPrevented && part.value === value) change(value);
    });
  });
}

/**
 * Create the controls and status for a preview. The caller loads the BarkUI parts and applies requests via sync.
 * @param {Document} doc
 * @param {{
 *   onWidthChange: (width: number) => void,
 *   onToggleGuides: (showGuides: boolean) => void,
 *   onStressChange: (stress: StressMode) => void,
 * }} options
 */
export function createViewportBar(doc, { onWidthChange, onToggleGuides, onStressChange }) {
  const bar = doc.createElement('div');
  bar.dataset.slot = 'agility-viewport-bar';

  const widthControl = doc.createElement('ui-segmented-control');
  widthControl.dataset.slot = 'segmented-control';
  widthControl.setAttribute('aria-label', 'Preview width');
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  widthControl.append(indicator);
  for (const [value, width] of WIDTHS) {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = `${width} px`;
    widthControl.append(item);
  }

  /** @type {ViewportState} */
  let current = { width: 1280, showGuides: false, stress: 'off' };
  const guides = createChromeButton(doc, 'Grid guides', () => onToggleGuides(!current.showGuides));
  guides.setDisabled(false);

  const stressSelect = /** @type {SelectPart} */ (doc.createElement('ui-select'));
  stressSelect.dataset.slot = 'select';
  stressSelect.setAttribute('aria-label', 'Copy stress');
  stressSelect.items = Object.entries(STRESS_LABELS).map(([value, label]) => ({ value, label }));
  const trigger = doc.createElement('ui-select-trigger');
  const triggerSlot = doc.createElement('span');
  triggerSlot.dataset.slot = 'select-trigger';
  triggerSlot.tabIndex = 0;
  triggerSlot.setAttribute('aria-label', 'Copy stress');
  triggerSlot.append(doc.createElement('ui-select-value'));
  trigger.append(triggerSlot);
  stressSelect.append(trigger);

  const status = doc.createElement('p');
  status.dataset.slot = 'agility-viewport-status';
  status.setAttribute('aria-live', 'polite');
  bar.append(widthControl, guides.host, stressSelect, status);

  onCommittedValue(widthControl, (value) => {
    const width = WIDTHS.get(value);
    if (width !== undefined && width !== current.width) onWidthChange(width);
  });
  onCommittedValue(stressSelect, (value) => {
    if (value !== current.stress && Object.hasOwn(STRESS_LABELS, value)) {
      onStressChange(/** @type {StressMode} */ (value));
    }
  });

  /** @param {ViewportState} state */
  function sync({ width, showGuides, stress }) {
    current = { width, showGuides, stress };
    const value = String(width);
    syncValue(widthControl, WIDTHS.has(value) ? value : null);
    syncValue(stressSelect, stress);
    guides.slot.setAttribute('aria-pressed', String(showGuides));
    guides.slot.toggleAttribute('data-pressed', showGuides);
    const frame = selectFrame(width) === 'compact' ? 'Compact' : 'Wide';
    const mode = stress === 'off' ? 'Copy stress off' : STRESS_LABELS[stress];
    const message = `${width} px · ${frame} · ${mode}`;
    if (status.textContent !== message) status.textContent = message;
  }

  sync(current);
  return { bar, sync };
}
