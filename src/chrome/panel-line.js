// Under the page the panel is one line, as high with nothing chosen as with a picture, so the page never moves for it.
// It holds what can't be done in the page itself (a heading's level, a picture's file and alt text, a link's address),
// and Details opens the whole form over it. The line stands still then: only its fields go up into the form.
// On a phone it has the block's name, + Block and Details, and the form has the rest.
// The form can be closed over a field with something wrong in it, or a photo on its way: that is then said in the bar
// (panel-line-said.js). From 1660 px the panel is a column beside the page, with no line (index.html).
import { createChromeButton } from './button.js';
import { mountLineSaid } from './panel-line-said.js';

/** The fields that stand in the line, by name. Of the picture's address only Choose image… does. */
const IN_LINE = ['level', 'alt', 'href', 'src'];
const WIDE = '(width >= 700px)';
const CHOOSE = 'ui-button[aria-label="Choose image…"]', PARTS = 'ui-field-label, ui-input, ui-textarea';
const GAP = 8;

/** @type {WeakMap<Element, (on: boolean) => void>} */ const forms = new WeakMap();

/** Opens the form, before something puts the focus in a field of it. @param {Element | null | undefined} inspector */
export const openForm = (inspector) => { if (inspector) forms.get(inspector)?.(true); };

/** Marks what is only in the form. The list's and the form's own fields come and go, and are never in the line
 * (index.html). @param {Element} panel @param {Element[]} line what the line has besides fields
 * @returns {(shut: boolean) => void} shapes the fields for the line or the form */
function markForm(panel, line) {
  const form = (/** @type {Element} */ node) => node.toggleAttribute('data-form', true);
  /** @type {{ field: HTMLElement, flex: string, was: string }[]} */ const inLine = [];
  for (const node of panel.children) if (!line.includes(node) && !node.matches('[data-block-type]')) form(node);
  for (const field of panel.querySelectorAll('[data-block-type] > ui-field')) {
    const name = field.querySelector('input, textarea')?.getAttribute('name') ?? '';
    if (!IN_LINE.includes(name)) form(field);
    else {
      for (const node of [field, field.parentElement]) node?.toggleAttribute('data-in-line', true);
      for (const part of field.children) {
        if (name === 'src' ? !part.querySelector(CHOOSE) : !part.matches(PARTS)) form(part);
      }
      for (const button of name === 'src' ? field.querySelectorAll(`ui-button:not(${CHOOSE})`) : []) form(button);
      const { style } = /** @type {HTMLElement} */ (field);
      inLine.push({ field: /** @type {HTMLElement} */ (field), was: style.flex,
        flex: name === 'src' ? '0 0 auto' : name === 'level' ? '0 0 8rem' : '1 1 0' });
    }
  }
  /** In the line a field's name stands beside its box. @param {boolean} shut */
  return (shut) => {
    for (const { field, flex, was } of inLine) Object.assign(field.style, shut
      ? { flex, flexDirection: 'row', alignItems: 'center', gap: '0.5rem', maxInlineSize: '28rem' }
      : { flex: was, flexDirection: '', alignItems: '', gap: '', maxInlineSize: 'none' });
  };
}

/** @param {{ doc: Document, editor: Element, inspector?: Element | null }} ctx */
export function mountPanelLine({ doc, editor, inspector }) {
  const aside = /** @type {HTMLElement | null | undefined} */ (inspector), win = doc.defaultView;
  const panel = aside?.querySelector('[data-slot=agility-block-inspector]');
  const find = (/** @type {string} */ selector) => /** @type {HTMLElement | null | undefined} */ (
    panel?.querySelector(`:scope > ${selector}`));
  const name = find('[data-slot=agility-panel-add]'), actions = find('[data-slot=agility-block-actions]');
  if (!aside || !panel || !name || !actions || !win?.MutationObserver || !win.matchMedia) return;
  const layout = /** @type {HTMLElement | null} */ (actions.querySelector('[data-slot=agility-place-toggle]'));
  const remove = /** @type {HTMLElement | null} */ (actions.querySelector('[aria-label="Delete block"]'));
  const media = win.matchMedia(WIDE);
  /** Whether the form was down for a drag as Details was pressed (inspector-low.js). */ let down = false;
  const details = createChromeButton(doc, 'Details', () => {
    // The press has already brought it back: that is what the author asked for, not to close it.
    open(down || !shown);
    down = false;
  });
  details.host.addEventListener('pointerdown', () => { down = aside.hasAttribute('data-low'); }, true);
  details.setDisabled(false);
  const line = doc.createElement('div');
  line.dataset.slot = 'agility-line-actions';
  line.style.cssText = 'position:sticky;bottom:-0.5rem;z-index:1;align-items:center;padding-block:0.5rem;'
    + 'margin-block-end:-0.5rem;background:var(--ui-background)';
  line.append(details.host);
  panel.append(line);
  const shape = markForm(panel, [name, line, ...panel.querySelectorAll('[data-slot=agility-block-empty]')]);

  /** Whether the author has it open. It stays so from block to block. */ let wanted = false;
  /** Whether it is open now: with no block chosen, or beside the page, there is nothing to open. */ let shown = false;
  const beside = () => win.getComputedStyle(/** @type {Element} */ (aside.parentElement)).display === 'grid';

  /** Puts `node` where it belongs, once, and gives it the focus back if the move took it.
   * @param {HTMLElement | null} node @param {Element} home @param {Node | null} [before] */
  function put(node, home, before = null) {
    if (!node || (node.parentElement === home && node.nextSibling === before)) return;
    const focus = /** @type {HTMLElement | null} */ (doc.activeElement);
    const held = node.contains(focus);
    home.insertBefore(node, before);
    if (held && focus && doc.activeElement !== focus) focus.focus({ preventScroll: true });
  }

  function draw() {
    const column = beside(), chosen = !actions?.hasAttribute('hidden'), wide = media.matches, was = shown;
    shown = wanted && chosen && !column;
    details.host.hidden = column || !chosen;
    details.slot.setAttribute('aria-expanded', String(shown));
    line.hidden = column;
    if (column) aside?.removeAttribute('data-line');
    else aside?.setAttribute('data-line', wide ? 'wide' : 'phone');
    aside?.toggleAttribute('data-open', shown);
    shape(!column && !shown);
    // On a phone + Block stands by Details, at the end.
    if (name) Object.assign(name.style, wide || column ? { flex: 'none', justifyContent: 'flex-start' }
      : { flex: '1 1 0', justifyContent: 'space-between' });
    // In the order they are seen, which Tab follows: the name and + Block before the line's fields, or under the form.
    if (shown) put(name ?? null, line, details.host);
    else put(name ?? null, /** @type {Element} */ (panel), /** @type {Element} */ (panel).firstElementChild === name
      ? name?.nextSibling : /** @type {Element} */ (panel).firstChild);
    const home = !column && wide ? line : /** @type {Element} */ (actions);
    const end = home === line ? null : actions?.querySelector(':scope > p') ?? null;
    put(remove, home, end);
    put(layout, home, remove ?? end);
    // The end of the row is Delete block's. In the line the first of the three takes the free room.
    const slot = (/** @type {HTMLElement | null} */ host) => /** @type {HTMLElement | null | undefined} */ (
      host?.querySelector('[data-slot=button]'));
    const last = slot(remove);
    if (last) last.style.marginInlineStart = home === line ? '' : 'auto';
    details.slot.style.marginInlineStart = 'auto';
    said();
    if (shown && !was) reveal();
  }

  /** @param {boolean} on */
  function open(on) {
    wanted = on;
    draw();
  }

  /** The form that opened may lie over the block it is about: the page scrolls the block clear of it. */
  function reveal() {
    const block = editor.querySelector('[data-slot=agility-block][aria-selected=true]')?.getBoundingClientRect();
    if (!block || !win || !aside) return;
    const top = parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0;
    const over = block.bottom + GAP - aside.getBoundingClientRect().top;
    if (over > 0) win.scrollBy({ top: Math.max(0, Math.min(over, block.top - top - GAP)), behavior: 'instant' });
  }

  const said = mountLineSaid({ editor, panel, closed: () => !shown && !beside(), open: () => open(true) });
  forms.set(aside, open);
  // Layout's fields are in the form. Left open there, the press only shows them again.
  layout?.addEventListener('click', (event) => {
    if (shown || beside()) return;
    const expanded = layout.querySelector('[aria-expanded]')?.getAttribute('aria-expanded') === 'true';
    if (expanded) event.stopPropagation();
    open(true);
  }, true);
  // Enter on a block with no words of its own in the page puts the focus in its first field.
  editor.addEventListener('bp-agility:edit-block', () => open(true), true);
  media.addEventListener?.('change', draw);
  new win.MutationObserver(draw).observe(actions, { attributes: true, attributeFilter: ['hidden'] });
  if (win.ResizeObserver) new win.ResizeObserver(draw).observe(/** @type {Element} */ (aside.parentElement));
  draw();
}
