import { selectFrame } from '../geometry/breakpoints.js';
import { UNSEEN } from './calm-bar.js';
import { offerField, offerOf } from './phone-offer.js';
import { onCommittedValue, syncValue } from './value-part.js';
import { choice, menu, named } from './view-menu.js';
import { isStressMode, STRESS_LABELS, STRESS_MARKUP } from './viewport-stress.js';

/** @typedef {ReturnType<typeof import('../core/copy-stress.js').synthesizeCopyStressVariants>[number]['name']} Case */
/** @typedef {'off' | Case} StressMode */
/** @typedef {{ width: number, showGuides: boolean, stress: StressMode }} ViewportState */
/** @typedef {ViewportState & { narrowed?: boolean, frame?: string, wide?: boolean, usual?: number }} ViewportShown */
/** @typedef {HTMLElement & { value?: string | null }} ValuePart */
/** @typedef {ValuePart & { items: { value: string, label: string }[] }} SelectPart */

const WIDTHS = new Map([375, 430, 768, 1280, 1440].map((width) => [String(width), width]));
const OFF_ON = /** @type {const} */ ([['off', 'Off'], ['on', 'On']]);
let nextStressId = 0;

/**
 * Create the controls and status for a preview. The caller loads the BarkUI parts and applies requests via sync.
 * @param {Document} doc
 * @param {{
 *   onWidthChange: (width: number) => void,
 *   onToggleGuides: (showGuides: boolean) => void,
 *   onStressChange: (stress: StressMode) => void,
 *   onWideChange?: (wide: boolean) => void, editorBar?: Element | null,
 * }} options `editorBar`: the bar of the editor whose phone page can have an order of its own
 */
export function createViewportBar(doc, { onWidthChange, onToggleGuides, onStressChange, onWideChange, editorBar }) {
  const bar = doc.createElement('div');
  bar.dataset.slot = 'agility-viewport-bar';
  const space = 'calc(var(--ui-spacing, 0.25rem)*3)';
  Object.assign(bar.style,
    { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: space, paddingInline: space });

  const { control: widthControl, items: widthItems } = choice(doc, 'Preview width',
    [...WIDTHS].map(([value, width]) => [value, `${width} px`]));
  // Tighter than BarkUI's default, so the five widths keep one row in a 390 px window.
  for (const item of widthItems.values()) item.style.paddingInline = 'clamp(3px, (100vw - 366px)/8, 10px)';

  /** @type {ViewportState} */
  let current = { width: 1280, showGuides: false, stress: 'off' };
  let pressed = false;
  const { control: guides } = choice(doc, 'Grid guides', OFF_ON);
  // At large text a Wide width can show Compact (frameAt in canvas-fit.js): this shows the Wide layout anyway, so the
  // author can still edit what most readers see. Shown only then, and on while the canvas shows it.
  const { control: wide } = choice(doc, 'Wide layout', OFF_ON);
  const wideField = named(doc, 'Wide layout', wide);
  wide.title = 'Show the Wide layout at your text size';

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
  // Its 12 rem minimum ran past a phone window at 200 % text (384 px): it keeps to the menu, ring and all.
  pick.style.minInlineSize = 'min(calc(var(--ui-spacing)*48), 100vw - 64px)';
  stressSelect.items = Object.entries(STRESS_LABELS).map(([value, label]) => ({ value, label }));

  const status = doc.createElement('p');
  status.dataset.slot = 'agility-viewport-status';
  status.setAttribute('aria-live', 'polite');
  const SEEN = `margin:0;font-size:0.875rem;line-height:calc(${space}*3)`;
  status.style.cssText = SEEN;
  const { popover, button, tools, say, destroy } = menu(doc, 'View');
  tools.append(named(doc, 'Preview width', widthControl), named(doc, 'Grid guides', guides), stressField, wideField);
  /** @type {Partial<Record<keyof ViewportShown, unknown>>} */ let last = {};
  // The menu shuts first, and focus stays at its button: what the button stood in is gone afterwards.
  const phone = editorBar && offerField(doc, editorBar, () => sync(last),
    () => { popover.open = false; button.focus(); });
  if (phone) tools.append(phone.field);
  bar.append(popover, status);

  onCommittedValue(widthControl, (value) => {
    const width = WIDTHS.get(value);
    if (width !== undefined && width !== current.width) onWidthChange(width);
  });
  onCommittedValue(guides, (value) => { if ((value === 'on') !== current.showGuides) onToggleGuides(value === 'on'); });
  onCommittedValue(wide, (value) => { if ((value === 'on') !== pressed) onWideChange?.(value === 'on'); });
  onCommittedValue(stressSelect, (value) => {
    if (value !== current.stress && isStressMode(value)) onStressChange(value);
  });

  /** @param {Partial<Record<keyof ViewportShown, unknown>>} state narrowed: the canvas is drawn narrower */
  function sync(state) {
    last = state;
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
    syncValue(guides, showGuides ? 'on' : 'off');
    // The frame the canvas shows, which at large text can be Compact at a Wide width (frameAt in canvas-fit.js).
    const shown = state.frame ?? selectFrame(width);
    pressed = state.wide === true && shown === 'wide';
    wideField.style.display = state.wide === undefined ? 'none' : 'grid';
    syncValue(wide, pressed ? 'on' : 'off');
    const frame = pressed ? 'Wide layout, as readers on a large screen see it · Your text size would pick Compact, so '
      + 'the canvas may scroll sideways' : `${shown === 'compact' ? 'Compact' : 'Wide'}${
        state.narrowed === true ? ', fit to the window' : ''}`;
    const message = stress === 'off'
      ? `${width} px · ${frame}`
      : `${width} px · ${frame} · Preview with ${STRESS_LABELS[stress].toLowerCase()} · Read-only`;
    // In the editor's bar the switch says which layout it is, and View what is switched on in it, so an author never
    // takes the test text for their own words gone: "View: test text", "View: 768 px".
    status.style.cssText = bar.closest?.('[data-slot=agility-bar]') ? UNSEEN : SEEN;
    const own = editorBar && offerOf(editorBar);
    const on = [stress !== 'off' && 'test text', width !== (state.usual ?? width) && `${width} px`, pressed && 'wide',
      showGuides && 'guides'].filter((words) => typeof words === 'string');
    // On a phone in both layouts: a message about the phone page has no room for the button there.
    const all = own ? [...on, 'own order'] : on;
    say(shown === 'compact' ? all : on, all);
    if (status.textContent !== message) {
      status.textContent = message;
    }
  }

  if (phone) phone.sync(); else sync(current);
  return { bar, button, sync, destroy() { phone?.stop(); destroy(); } };
}
