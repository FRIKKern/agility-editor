import { selectFrame } from '../geometry/breakpoints.js';
import { createChromeButton } from './button.js';
import { ROOMY } from './header-room.js';
import { onCommittedValue, syncValue } from './value-part.js';

/** @typedef {ReturnType<typeof import('../core/copy-stress.js').synthesizeCopyStressVariants>[number]['name']} Case */
/** @typedef {'off' | Case} StressMode */
/** @typedef {{ width: number, showGuides: boolean, stress: StressMode }} ViewportState */
/** @typedef {ViewportState & { narrowed?: boolean, frame?: string, wide?: boolean }} ViewportShown */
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
  <ui-field-label data-slot="field-label">Canvas text</ui-field-label>
  <ui-select data-slot="select" aria-label="Canvas text">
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

/**
 * Create the controls and status for a preview. The caller loads the BarkUI parts and applies requests via sync.
 * @param {Document} doc
 * @param {{
 *   onWidthChange: (width: number) => void,
 *   onToggleGuides: (showGuides: boolean) => void,
 *   onStressChange: (stress: StressMode) => void,
 *   onWideChange?: (wide: boolean) => void,
 * }} options
 */
export function createViewportBar(doc, { onWidthChange, onToggleGuides, onStressChange, onWideChange }) {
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
  // At large text a Wide width can show Compact (frameAt in canvas-fit.js): this shows the Wide layout anyway, so the
  // author can still edit what most readers see. Shown only then, and pressed while the canvas shows it.
  const wide = createChromeButton(doc, 'Wide layout', () => onWideChange?.(!pressed));
  wide.setDisabled(false);
  wide.slot.title = 'Show the Wide layout at your text size';
  let pressed = false;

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
  // The tools fold behind Width, named for what it changes and read with the readout beside it ("Width 375 px ·
  // Compact"). A window under 600 px, or one short for its text, starts folded, as the canvas needs the room; a
  // roomier one starts open. The fold follows the window until Width or a tool is used.
  const tools = doc.createElement('div');
  tools.dataset.slot = 'agility-viewport-tools';
  tools.id = `${labelId}-tools`;
  tools.append(widthControl, guides.host, stressField, wide.host);
  const toggle = createChromeButton(doc, 'Width', () => {
    chosen = true;
    fold(!open);
    // Lying over the canvas, the tools take focus as a popover does, since the page may scroll Width out of sight.
    if (over) /** @type {HTMLElement | null} */ (widthControl.querySelector('[tabindex="0"]'))?.focus();
    reveal();
  });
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
    toggle.slot.setAttribute('aria-expanded', String(open));
    place();
  }
  const view = doc.defaultView;
  const roomy = view?.matchMedia?.(ROOMY);

  // Where they start folded, the open tools lie over the canvas, under the bar (its own box, or the editor's bar's
  // that it joins) and at the window's top once the page scrolls the bar away; at the top all along they covered it at
  // 200 % text. The page scrolls just enough to show them whole and keep the selected block between them and the
  // inspector. Escape, or a press or focus outside the bar, folds them.
  const OVER = { position: 'fixed', insetInline: '0', zIndex: '2', flexWrap: 'wrap', alignItems: 'end',
    gap: space, padding: space, background: 'var(--ui-background)', borderBottom: '1px solid var(--ui-border)' };
  let over = false;
  const box = () => (bar.style.display === 'contents' ? bar.parentElement ?? bar : bar).getBoundingClientRect();
  const pin = () => { if (over) tools.style.top = `${Math.max(0, box().bottom)}px`; };
  /** @param {Event} event */
  const outside = (event) => { if (!bar.contains(/** @type {Node} */ (event.target))) fold(false); };
  // Escape closes the innermost thing first: a list open in the tools, even while focus is still on its trigger, keeps
  // the tools open. Seen before the list takes the key, as it closes on it.
  /** @type {Event | undefined} */ let listKey;
  const lists = (/** @type {Event} */ event) => { if (tools.querySelector('[data-open]')) listKey = event; };
  /** @param {Event} event */
  const escape = (event) => {
    if (/** @type {KeyboardEvent} */ (event).key !== 'Escape' || event.defaultPrevented || event === listKey) return;
    fold(false);
    toggle.slot.focus();
  };
  function place() {
    const next = open && !!roomy && !roomy.matches;
    const styles = Object.entries(OVER).map(([key, value]) => [key, next ? value : '']);
    Object.assign(tools.style, Object.fromEntries(styles));
    tools.style.display = !open ? 'none' : next ? 'flex' : 'contents';
    if (next !== over) {
      // The editor's bar is sticky, so its stacking order, not the tools', decides whether the canvas paints over them.
      const host = /** @type {HTMLElement | null} */ (bar.parentElement);
      if (host) host.style.zIndex = next ? '2' : '';
      const on = next ? 'addEventListener' : 'removeEventListener';
      for (const type of ['pointerdown', 'focusin']) doc[on](type, outside, true);
      for (const type of ['scroll', 'resize']) view?.[on](type, pin);
      bar[on]('keydown', escape);
      bar[on]('keydown', lists, true);
    }
    over = next;
    if (!over) tools.style.top = '';
    pin();
  }
  // On opening the tools, and as a new width redraws the canvas: the block clears the tools above and, by the scroll
  // margin the page gives a selected block, the inspector below.
  function reveal() {
    pin();
    const past = over && view ? Math.min(tools.getBoundingClientRect().bottom - view.innerHeight, box().bottom) : 0;
    if (past > 0) { view?.scrollBy(0, past); pin(); }
    const picked = over && doc.querySelector('[data-slot=agility-block][aria-selected=true]');
    if (!picked || !view) return;
    const { top, bottom } = picked.getBoundingClientRect();
    const start = tools.getBoundingClientRect().bottom;
    const end = view.innerHeight - (parseFloat(view.getComputedStyle(picked).scrollMarginBottom) || 0);
    // Scrolled down, the bar goes and the tools rise to the window's top: the block may then come up to their height.
    const shift = bottom > end ? Math.min(bottom - end, top - tools.offsetHeight) : Math.min(top - start, 0);
    if (shift) view.scrollBy(0, shift);
  }
  fold(roomy ? roomy.matches : true);
  roomy?.addEventListener?.('change', () => { if (chosen) place(); else fold(roomy.matches); });

  onCommittedValue(widthControl, (value) => {
    const width = WIDTHS.get(value);
    if (width !== undefined && width !== current.width) onWidthChange(width);
  });
  onCommittedValue(stressSelect, (value) => {
    if (value !== current.stress && isStressMode(value)) onStressChange(value);
  });

  /** @param {Partial<Record<keyof ViewportShown, unknown>>} state narrowed: the canvas is drawn narrower */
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
    // The frame the canvas shows, which at large text can be Compact at a Wide width (frameAt in canvas-fit.js).
    const shown = state.frame ?? selectFrame(width);
    pressed = state.wide === true && shown === 'wide';
    wide.host.style.display = state.wide === undefined ? 'none' : '';
    wide.slot.setAttribute('aria-pressed', String(pressed));
    wide.slot.toggleAttribute('data-pressed', pressed);
    const frame = pressed ? 'Wide layout, as readers on a large screen see it · Your text size would pick Compact, so '
      + 'the canvas may scroll sideways' : `${shown === 'compact' ? 'Compact' : 'Wide'}${
        state.narrowed === true ? ', fit to the window' : ''}`;
    const message = stress === 'off'
      ? `${width} px · ${frame}`
      : `${width} px · ${frame} · Preview with ${STRESS_LABELS[stress].toLowerCase()} · Read-only`;
    if (status.textContent !== message) status.textContent = message;
    reveal();
  }

  sync(current);
  return { bar, sync };
}
