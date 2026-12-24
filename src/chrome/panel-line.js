// Under the page the panel is one line, as high with nothing chosen as with a picture, so the page never moves for it.
// It holds what can't be done in the page itself (a heading's level, a picture's file and alt text, a link's address),
// and Details opens the whole form over it. The line stands still then, at the form's foot: only its fields go up.
// The order in the page is the order you see, so the block's name and + Block move into the line as the form opens.
// On a phone the line has the block's name, + Block and Details, and the form has the rest. With text so large that
// the three have no room side by side, the name stands on a row of its own over the two.
// The form can be closed over a field with something wrong in it, or a photo on its way: that is then said in the bar
// (panel-line-said.js). From 1660 px the panel is a column beside the page, with no line (index.html).
import { createChromeButton } from './button.js';
import { mountLayoutCloses } from './layout-closes.js';
import { NARROW } from './panel-add.js';
import { bringUp } from './panel-away.js';
import { markForm } from './panel-line-fields.js';
import { mountLineSaid } from './panel-line-said.js';
import { mountMoves } from './panel-move.js';
import { withShort } from './said-fit.js';
import { scrollToClear } from './scrolled-away.js';
import { ONLY_BLOCK } from '../ops/remove-block.js';

/** 700 px, and more as the text gets larger. */
const WIDE = '(width >= 43.75em)';
const GAP = 8;
withShort(ONLY_BLOCK, 'Add another block before deleting it.');
/** The name's row where it stands alone, and the line's height with it. With nothing chosen there is no name. */
const NAME = '1.75rem', TALL = `calc(${NAME} + 0.5rem + var(--ui-spacing)*9)`;
/** @type {WeakMap<Element, () => void>} */ const forms = new WeakMap();

/** Opens the form, before something puts the focus in a field of it. @param {Element | null | undefined} inspector */
export const openForm = (inspector) => { if (inspector) forms.get(inspector)?.(); };

/** @param {{ doc: Document, editor: Element, inspector?: Element | null, popover?: { open?: boolean },
 *   say?: (words: string) => void, keeps?: () => string }} ctx `popover` is + Block's menu */
export function mountPanelLine({ doc, editor, inspector: aside, popover, say, keeps }) {
  const win = doc.defaultView, panel = aside?.querySelector('[data-slot=agility-block-inspector]');
  const find = (/** @type {string} */ slot) => /** @type {HTMLElement | null | undefined} */ (
    panel?.querySelector(`:scope > [data-slot=agility-${slot}]`));
  const name = find('panel-add'), actions = find('block-actions'), page = aside?.parentElement;
  if (!aside || !panel || !page || !name || !actions || !win?.MutationObserver || !win.matchMedia) return;
  const hint = find('block-empty'), numbers = find('place-disclosure'), after = name.nextSibling;
  const layout = /** @type {HTMLElement | null} */ (actions.querySelector('[data-slot=agility-place-toggle]'));
  const remove = /** @type {HTMLElement | null} */ (actions.querySelector('[aria-label="Delete block"]'));
  const slotOf = (/** @type {Element | null} */ host) => /** @type {HTMLElement | null | undefined} */ (
    host?.querySelector('[data-slot=button]'));
  const expanded = () => slotOf(layout)?.getAttribute('aria-expanded') === 'true';
  const title = /** @type {HTMLElement | null} */ (name.querySelector('h2'));
  const media = win.matchMedia(WIDE), narrow = win.matchMedia(NARROW);
  const beside = () => win.getComputedStyle(page).display === 'grid';

  /** Whether the author has it open. It stays so from block to block. */ let wanted = false;
  /** Whether it is open now: with no block chosen, or beside the page, there is nothing to open. */ let shown = false;
  /** Whether the form was down for a drag as Details was pressed (inspector-low.js). */ let down = false;
  /** Whether Details or Layout was pressed by key: the focus then goes to the first field that came. By mouse or
   * touch it stays, so that a phone's keyboard doesn't come up. */ let byKey = false;
  /** Whether a pointer is down. */ let pressed = false;

  const details = createChromeButton(doc, 'Details', () => {
    // The press has already brought it back: that is what the author asked for, not to close it.
    const on = down || !shown, keys = byKey;
    down = byKey = false;
    open(on);
    if (on && keys) enter(panel.querySelector(':scope > [data-block-type]:not([hidden])'));
  });
  details.setDisabled(false);
  const line = doc.createElement('div');
  line.dataset.slot = 'agility-line-actions';
  line.append(details.host);
  panel.append(line);
  const shape = markForm(panel, [name, line, ...hint ? [hint] : []]);

  const moves = mountMoves({ doc, editor, say, keeps }, name, line, actions, () => draw());

  /** @param {Element | null | undefined} part */
  function enter(part) {
    const boxes = /** @type {NodeListOf<HTMLInputElement> | undefined} */ (
      part?.querySelectorAll('input:not([type=file], [type=hidden]), textarea'));
    [...boxes ?? []].find((box) => !box.disabled && !box.closest('[hidden]'))?.focus();
  }

  /** Moves a part of the line, and the focus stays on it.
   * @param {HTMLElement | null} node @param {Element} home @param {Node | null} before */
  function put(node, home, before) {
    if (!node || (node.parentElement === home && node.nextSibling === before)) return;
    const focus = /** @type {HTMLElement | null} */ (doc.activeElement), held = node.contains(focus);
    home.insertBefore(node, before);
    if (held && doc.activeElement !== focus) focus?.focus({ preventScroll: true });
  }

  const draw = () => {
    const column = beside(), chosen = !actions.hasAttribute('hidden'), wide = media.matches, was = shown;
    // The window became narrower, or left the column, with the caret in a field that the line hasn't: the form opens.
    // Read before anything is hidden, as the browser takes the focus from what is.
    const at = doc.activeElement, held = panel.contains(at) && !at?.closest('[hidden]')
      && at?.closest(`[data-form], [data-block-type]${wide ? ':not([data-in-line])' : ''}`);
    // So it does for Layout and Delete block, which a phone's line hasn't.
    const leaves = !wide && line.contains(at) && !details.host.contains(at);
    if (chosen && !column && (held || leaves)) wanted = true;
    shown = wanted && chosen && !column;
    if (column) aside.removeAttribute('data-line');
    else aside.setAttribute('data-line', wide ? 'wide' : 'phone');
    aside.toggleAttribute('data-open', shown);
    details.host.hidden = column || !chosen;
    details.slot.setAttribute('aria-expanded', String(shown));
    line.hidden = column || !chosen;
    // Two lines of the hint are as high as a button, so a phone's line is no higher with nothing chosen.
    if (hint) Object.assign(hint.style, column ? { fontSize: '', lineHeight: '' }
      : { fontSize: '0.8125rem', lineHeight: '1.25' });
    // Two rows: the name's parts are parts of the line themselves, and so is Details.
    const two = !column && narrow.matches;
    /** @type {HTMLElement} */ (aside).style.setProperty('--line', two && !title?.hidden ? TALL : '');
    Object.assign(/** @type {HTMLElement} */ (panel).style, { flexWrap: two && !shown ? 'wrap' : '' });
    Object.assign(line.style, { flexWrap: two ? 'wrap' : '', gap: two ? '0.5rem' : '' });
    details.slot.style.marginInlineStart = two ? 'auto' : '';
    if (title) Object.assign(title.style, { flex: two ? '1 1 100%' : '', lineHeight: two ? NAME : '' });
    // On a phone + Block stands by Details, at the end.
    Object.assign(name.style, { display: two ? 'contents' : 'flex',
      flex: column ? '' : !chosen ? 'none' : shown || !wide ? '1 1 0' : '0 1 auto',
      justifyContent: wide || column ? 'flex-start' : 'space-between' });
    // An open menu hangs on + Block, so it closes before its button moves.
    if ((name.parentElement === line) !== shown && popover && name.querySelector('[aria-expanded=true]')) {
      popover.open = false;
    }
    // First in the line, and in the panel.
    put(name, shown ? line : panel, !shown ? after : line.firstChild === name ? name.nextSibling : line.firstChild);
    // Layout and Delete block are in the line, or on a phone and beside the page in the form.
    const home = !column && wide ? line : actions, end = home === line ? null : actions.querySelector(':scope > p');
    put(remove, home, end);
    put(layout, home, remove ?? end);
    moves(wide, column);
    const last = slotOf(remove);
    if (last) last.style.marginInlineStart = home === line ? '' : 'auto';
    // With all in place, the fields get the room there is.
    if (!shape(!column && !shown, wide)) return open(true);
    // Layout closes with the form, so its button never says that fields are open which nobody sees.
    if (chosen && !column && !shown && expanded()) slotOf(layout)?.click();
    said();
    if (shown && !was) reveal();
  };

  /** @param {boolean} on */
  const open = (on) => {
    if (on) bringUp(aside);
    wanted = on;
    draw();
  };

  /** The form that opened may lie over the block it is about: the page scrolls the block clear of it. The block just
   * chosen isn't marked yet. A pointer that is down may begin a drag: then it waits (block-inspector-row.js). */
  const reveal = () => {
    const [id] = /** @type {{ selected?: string[] }} */ (/** @type {unknown} */ (editor)).selected ?? [];
    const block = [...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((node) => node.getAttribute('data-block-id') === id)?.getBoundingClientRect();
    if (!block || pressed) return;
    const top = parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0;
    const over = block.bottom + GAP - aside.getBoundingClientRect().top;
    scrollToClear(editor, Math.min(over, block.top - top - GAP));
  };

  const said = mountLineSaid({ editor, panel, closed: () => !shown && !beside(), open: () => open(true) });
  forms.set(aside, () => open(true));
  // Each press says anew how it was made, so one that was broken off leaves nothing behind.
  for (const type of ['pointerdown', 'keydown']) win.addEventListener(type, (event) => {
    const { target, key } = /** @type {KeyboardEvent} */ (event), at = /** @type {Node} */ (target);
    pressed = type === 'pointerdown';
    byKey = (key === 'Enter' || key === ' ') && Boolean(details.host.contains(at) || layout?.contains(at));
    down = type === 'pointerdown' && aside.hasAttribute('data-low') && details.host.contains(at);
  }, true);
  for (const type of ['pointerup', 'pointercancel']) win.addEventListener(type, () => { pressed = false; }, true);
  layout?.addEventListener('click', () => { if (!shown && !expanded() && !beside()) open(true); }, true);
  layout?.addEventListener('click', () => {
    if (!shown || !expanded()) return;
    if (byKey) enter(numbers);
    byKey = false;
  });
  mountLayoutCloses({ editor, aside, panel, layout, closeForm: () => open(false) });
  // The page's only block can't be deleted. The reason stands in the form, which may be closed.
  const refused = () => {
    const note = actions.querySelector('[id^=agility-delete-note-]:not([hidden])');
    if (note && !shown && !beside()) say?.(note.textContent ?? '');
  };
  remove?.addEventListener('click', refused);
  remove?.addEventListener('keydown', ({ key }) => { if (key === 'Enter' || key === ' ') refused(); });
  // Enter on a block with no words in the page puts the focus in its first field.
  editor.addEventListener('bp-agility:edit-block', () => open(true), true);
  // Another block, or one that is filled from a field now: the line has other fields.
  for (const type of ['select', 'ops']) editor.addEventListener(`bp-agility:${type}`, draw);
  for (const size of [media, narrow]) size.addEventListener?.('change', draw);
  new win.MutationObserver(draw).observe(actions, { attributes: true, attributeFilter: ['hidden'] });
  // Another width, a longer name, larger text, or a block of another kind: the line has other room.
  const sized = win.ResizeObserver && new win.ResizeObserver(draw);
  for (const node of [page, name, ...panel.querySelectorAll(':scope > [data-in-line]')]) sized?.observe(node);
  draw();
}
