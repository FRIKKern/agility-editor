import { selectFrame } from '../geometry/breakpoints.js';
import { createChromeButton } from './button.js';
import { rowHeight, UNSEEN } from './calm-bar.js';
import { ROOMY } from './header-room.js';
import { onCommittedValue, syncValue } from './value-part.js';
import { revealWidth } from './viewport-reveal.js';
import { isStressMode, STRESS_LABELS, STRESS_MARKUP } from './viewport-stress.js';

/** @typedef {ReturnType<typeof import('../core/copy-stress.js').synthesizeCopyStressVariants>[number]['name']} Case */
/** @typedef {'off' | Case} StressMode */
/** @typedef {{ width: number, showGuides: boolean, stress: StressMode }} ViewportState */
/** @typedef {ViewportState & { narrowed?: boolean, frame?: string, wide?: boolean, usual?: number }} ViewportShown */
/** @typedef {HTMLElement & { value?: string | null }} ValuePart */
/** @typedef {ValuePart & { items: { value: string, label: string }[] }} SelectPart */

const WIDTHS = new Map([375, 430, 768, 1280, 1440].map((width) => [String(width), width]));
let nextStressId = 0;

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
  const space = 'calc(var(--ui-spacing, 0.25rem)*3)';
  Object.assign(bar.style,
    { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: space, paddingInline: space });

  const widthControl = doc.createElement('ui-segmented-control');
  widthControl.dataset.slot = 'segmented-control';
  widthControl.setAttribute('aria-label', 'Preview width');
  widthControl.style.flexWrap = 'wrap';
  rowHeight(widthControl);
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  widthControl.append(indicator);
  /** @type {Map<string, HTMLElement>} */ const widthItems = new Map();
  for (const [value, width] of WIDTHS) {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = `${width} px`;
    // Tighter than BarkUI's default, so the five widths keep one row in a 390 px window.
    item.style.paddingInline = 'calc(var(--ui-spacing, 0.25rem)*2)';
    widthControl.append(item);
    widthItems.set(value, item);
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
  const pick = /** @type {HTMLElement} */ (stressSelect.querySelector('button'));
  pick.setAttribute('aria-labelledby', `${labelId} ${valueId}`);
  // Its 12 rem minimum ran past a phone window at 200 % text (384 px): it keeps to the tools' row, ring and all.
  pick.style.minInlineSize = 'min(calc(var(--ui-spacing)*48), 100vw - var(--ui-spacing)*6)';
  stressSelect.items = Object.entries(STRESS_LABELS).map(([value, label]) => ({ value, label }));

  const status = doc.createElement('p');
  status.dataset.slot = 'agility-viewport-status';
  status.setAttribute('aria-live', 'polite');
  const SEEN = `margin:0;font-size:0.875rem;line-height:calc(${space}*3)`;
  status.style.cssText = SEEN;
  // What most authors seldom use waits behind View, folded until asked for.
  const tools = doc.createElement('div');
  tools.dataset.slot = 'agility-viewport-tools';
  tools.id = `${labelId}-tools`;
  tools.append(widthControl, guides.host, stressField, wide.host);
  const toggle = createChromeButton(doc, 'View', () => {
    fold(!open);
    // Lying over the canvas, the tools take focus as a popover does, since the page may scroll View out of sight.
    if (over) /** @type {HTMLElement | null} */ (widthControl.querySelector('[tabindex="0"]'))?.focus();
    reveal();
  });
  toggle.setDisabled(false);
  toggle.slot.setAttribute('aria-controls', tools.id);
  toggle.slot.title = 'Canvas width, grid guides and test page text';
  bar.append(toggle.host, status, tools);
  let open = false;
  /** @param {boolean} next */
  function fold(next) {
    open = next;
    tools.hidden = !open;
    toggle.slot.setAttribute('aria-expanded', String(open));
    place();
  }
  const view = doc.defaultView;
  const roomy = view?.matchMedia?.(ROOMY);

  // The open tools lie over the canvas: under the bar (its box, or the editor's bar it joins; at the window's top they
  // covered it at 200 % text), at the top once the page scrolls the bar away, and never past the editor, which keeps
  // room below for them so what follows is never under them. In a small window they take its width, and the page
  // scrolls to show them whole and keep the selected block between them and the inspector. In a roomy one they are a
  // card under View, one control to a line. Escape, or a press or focus outside, folds them.
  const edge = '1px solid var(--ui-muted-foreground)', shadow = '0 8px 24px rgb(0 0 0/25%)';
  const OVER = { position: 'fixed', zIndex: '2', gap: space, padding: space, background: 'var(--ui-background)' };
  const SHEET = { insetInline: '0', flexFlow: 'row wrap', alignItems: 'end', border: '0', borderBottom: edge,
    boxShadow: '' };
  const CARD = { insetInline: '0 auto', flexFlow: 'column', alignItems: 'start', border: edge, boxShadow: shadow };
  let over = false;
  const box = () => (bar.style.display === 'contents' ? bar.parentElement ?? bar : bar).getBoundingClientRect();
  const pin = () => {
    const ed = /** @type {HTMLElement | null | undefined} */ (bar.closest?.('bp-agility'));
    if (ed) ed.style.marginBlockEnd = '';
    if (!over) return;
    const [at, high, end] = [box().bottom, tools.offsetHeight || 0, ed?.getBoundingClientRect().bottom ?? Infinity];
    const gap = Math.max(0, high - (end - at));
    if (ed && gap) ed.style.marginBlockEnd = `${gap}px`;
    tools.style.top = `${Math.min(Math.max(0, at), end + gap - high)}px`;
    if (roomy?.matches) tools.style.left = `${toggle.slot.getBoundingClientRect().left}px`;
  };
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
    const next = open && !!roomy;
    if (next) Object.assign(tools.style, OVER, roomy.matches ? CARD : SHEET);
    tools.style.display = !open ? 'none' : next ? 'flex' : 'contents';
    if (next !== over) {
      const on = next ? 'addEventListener' : 'removeEventListener';
      for (const type of ['pointerdown', 'focusin']) doc[on](type, outside, true);
      for (const type of ['scroll', 'resize']) view?.[on](type, pin);
      bar[on]('keydown', escape);
      bar[on]('keydown', lists, true);
    }
    over = next;
    if (!over) tools.style.top = '';
    if (over) pin();
    else reveal();
  }
  const reveal = () => { if (over && roomy.matches) pin(); else revealWidth(doc, bar, tools, over, pin, box); };
  fold(false);
  const resize = () => place();
  roomy?.addEventListener?.('change', resize);
  function destroy() {
    roomy?.removeEventListener?.('change', resize);
    if (over) fold(false);
  }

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
    // A width the window picks while a width has focus takes the focus with it: the focused radio stays the checked
    // one and the tab stop, so the arrows go on from the width shown.
    const item = widthItems.get(value), focused = doc.activeElement;
    if (item && focused !== item && focused && widthControl.contains(focused)) item.focus();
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
    // In the editor's bar the switch says which layout it is, and View what is switched on in it, so an author never
    // takes the test text for their own words gone: "View: test text", "View: 768 px".
    status.style.cssText = bar.closest?.('[data-slot=agility-bar]') ? UNSEEN : SEEN;
    const on = stress !== 'off' ? 'test text' : width !== (state.usual ?? width) ? `${width} px`
      : pressed ? 'Wide layout' : showGuides ? 'grid guides' : '';
    const name = on ? `View: ${on}` : 'View';
    if (toggle.slot.textContent !== name) {
      toggle.slot.textContent = name;
      toggle.host.setAttribute('aria-label', name);
    }
    if (status.textContent !== message) {
      status.textContent = message;
    }
    reveal();
  }

  sync(current);
  return { bar, sync, destroy };
}
