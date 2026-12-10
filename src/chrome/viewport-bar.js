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
  off: 'Your own text',
  'text+40%': 'Text 40% longer',
  'heading-3x': 'Headings 3× longer',
  rtl: 'Right-to-left text',
  'unbroken-tokens': 'Long unbroken words',
  missing: 'Missing values',
  empty: 'Empty values',
};

const STRESS_MARKUP = `
<ui-field data-slot="field">
  <ui-field-label data-slot="field-label">Preview with</ui-field-label>
  <ui-select data-slot="select" aria-label="Preview with">
    <ui-select-trigger>
      <button type="button" data-slot="select-trigger">
        <ui-select-value></ui-select-value>
      </button>
    </ui-select-trigger>
  </ui-select>
</ui-field>`;

let nextStressId = 0;

/** @param {unknown} value @returns {value is StressMode} */
function isStressMode(value) {
  return typeof value === 'string' && Object.hasOwn(STRESS_LABELS, value);
}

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
  // Layout only, from the spacing token: the editor's page gutter, and rows that wrap with room between controls.
  const space = 'calc(var(--ui-spacing, 0.25rem)*3)';
  Object.assign(bar.style, { display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: space, paddingInline: space });

  const widthControl = doc.createElement('ui-segmented-control');
  widthControl.dataset.slot = 'segmented-control';
  widthControl.setAttribute('aria-label', 'Preview width');
  widthControl.style.flexWrap = 'wrap';
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  widthControl.append(indicator);
  for (const [value, width] of WIDTHS) {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = `${width} px`;
    // Tighter than BarkUI's default, so the five widths keep one row in a 390 px window.
    item.style.paddingInline = 'calc(var(--ui-spacing, 0.25rem)*2)';
    widthControl.append(item);
  }

  /** @type {ViewportState} */
  let current = { width: 1280, showGuides: false, stress: 'off' };
  const guides = createChromeButton(doc, 'Grid guides', () => onToggleGuides(!current.showGuides));
  guides.setDisabled(false);

  const parser = new (doc.defaultView?.DOMParser ?? DOMParser)();
  const parsed = parser.parseFromString(STRESS_MARKUP, 'text/html');
  const stressField = doc.importNode(parsed.body.firstElementChild, true);
  const stressSelect = /** @type {SelectPart} */ (stressField.querySelector('ui-select'));
  const labelId = `agility-viewport-stress-${++nextStressId}`;
  const valueId = `${labelId}-value`;
  stressField.querySelector('ui-field-label').setAttribute('id', labelId);
  stressSelect.querySelector('ui-select-value').setAttribute('id', valueId);
  stressSelect.querySelector('button').setAttribute('aria-labelledby', `${labelId} ${valueId}`);
  stressSelect.items = Object.entries(STRESS_LABELS).map(([value, label]) => ({ value, label }));

  const status = doc.createElement('p');
  status.dataset.slot = 'agility-viewport-status';
  status.setAttribute('aria-live', 'polite');
  Object.assign(status.style, { margin: '0', fontSize: '0.875rem', lineHeight: `calc(${space}*3)` });
  // The tools fold behind View, which keeps the readout beside it. A window under 600 px starts folded, as the
  // canvas needs the room; a wider one starts open. The fold follows the window until View or a tool is used.
  const tools = doc.createElement('div');
  tools.dataset.slot = 'agility-viewport-tools';
  tools.id = `${labelId}-tools`;
  tools.append(widthControl, guides.host, stressField);
  const toggle = createChromeButton(doc, 'View', () => { chosen = true; fold(!open); });
  toggle.setDisabled(false);
  toggle.slot.setAttribute('aria-controls', tools.id);
  toggle.slot.title = 'Canvas width, grid guides and test page text';
  bar.append(toggle.host, status, tools);
  let open = true;
  let chosen = false;
  tools.addEventListener('focusin', () => { chosen = true; });
  /** @param {boolean} next */
  function fold(next) {
    open = next;
    tools.hidden = !open;
    tools.style.display = open ? 'contents' : 'none';
    toggle.slot.setAttribute('aria-expanded', String(open));
  }
  const roomy = doc.defaultView?.matchMedia?.('(width >= 600px)');
  fold(roomy ? roomy.matches : true);
  roomy?.addEventListener?.('change', () => { if (!chosen) fold(roomy.matches); });

  onCommittedValue(widthControl, (value) => {
    const width = WIDTHS.get(value);
    if (width !== undefined && width !== current.width) onWidthChange(width);
  });
  onCommittedValue(stressSelect, (value) => {
    if (value !== current.stress && isStressMode(value)) onStressChange(value);
  });

  /** @param {Partial<Record<keyof ViewportState, unknown>>} state */
  function sync(state) {
    const { width: requestedWidth, showGuides: requestedGuides, stress: requestedStress } = state;
    const width = typeof requestedWidth === 'number' && Number.isFinite(requestedWidth) && requestedWidth >= 0
      ? requestedWidth : current.width;
    const showGuides = requestedGuides === true;
    const stress = isStressMode(requestedStress) ? requestedStress : 'off';
    current = { width, showGuides, stress };
    const value = String(width);
    syncValue(widthControl, WIDTHS.has(value) ? value : null);
    syncValue(stressSelect, stress);
    guides.slot.setAttribute('aria-pressed', String(showGuides));
    guides.slot.toggleAttribute('data-pressed', showGuides);
    guides.slot.title = showGuides ? 'Hide grid guides' : 'Show grid guides';
    const frame = selectFrame(width) === 'compact' ? 'Compact' : 'Wide';
    const message = stress === 'off'
      ? `${width} px · ${frame}`
      : `${width} px · ${frame} · Preview with ${STRESS_LABELS[stress].toLowerCase()} · Read-only`;
    if (status.textContent !== message) status.textContent = message;
  }

  sync(current);
  return { bar, sync };
}
