// Move up and Move down: the way to move a block for an author who doesn't know the handle, or can't drag. They are in
// sight as soon as a block is chosen. In the panel's line they are always in the same place at its right end, before
// Details: as words, or as two arrows in a window with less room. On a phone the arrows are between the block's name
// and + Block. In the column beside the page they are words between Apply and Layout: Tab out of the last field still
// comes to Apply first, and never to a button that moves the block. The window's width alone decides which, not what is
// chosen, so they stay where the author found them.
import { atEdge } from '../canvas/step-edge.js';
import { createChromeButton } from './button.js';
import { locked } from './save-lock.js';
import { brought } from './scrolled-away.js';

/** 960 px, and more as the text gets larger: room for the words beside + Block, a field and the rest of the line. */
export const ROOMY = '(width >= 60em)';
/** Text so large on a phone that the arrows would take a line of their own. They are in the form then. */
export const TIGHT = '(width < 12em)';

/** @typedef {Element & { moveBlock?: (step: -1 | 1) => void, readOnly: boolean, frame?: string, selected?: string[],
 *   section?: import('../model/types.js').Section | null }} Editor */

/** @param {{ doc: Document, editor: Element, say?: (words: string) => void, keeps?: () => string }} ctx `keeps`: why a
 * step would take words that are written and not on the page yet, or ''
 * @param {HTMLElement} name the row with the block's name and + Block @param {HTMLElement} line Details' row
 * @param {HTMLElement} form Apply's row @param {() => void} changed the window has other room now
 * @returns {(wide: boolean, column: boolean) => void} puts them where they belong */
export function mountMoves({ doc, editor: host, say, keeps }, name, line, form, changed) {
  const editor = /** @type {Editor} */ (host), win = doc.defaultView;
  const room = win?.matchMedia(ROOMY), tight = win?.matchMedia(TIGHT);
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-moves';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Move');
  /** The page goes with the block, as it does for Alt and the arrow. Where the button would go with the page, as near
   * the page's end, the page is put back: the button stays under the hand. */
  const follow = () => {
    if (!win) return;
    const at = row.getBoundingClientRect().top, [id] = editor.selected ?? [], { scrollX: left, scrollY: top } = win;
    const block = [...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((node) => node.getAttribute('data-block-id') === id);
    block?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    // Less than a pixel is only how the browser rounds.
    if (Math.abs(row.getBoundingClientRect().top - at) >= 1) win.scrollTo({ left, top, behavior: 'instant' });
    brought(block);
  };
  const press = (/** @type {-1 | 1} */ step) => {
    const why = keeps?.();
    if (why) return void say?.(why);
    editor.moveBlock?.(step);
    win?.requestAnimationFrame?.(follow);
  };
  const steps = /** @type {const} */ ([['Move up', -1, '↑'], ['Move down', 1, '↓']]);
  const buttons = steps.map(([label, step, sign]) => {
    const button = createChromeButton(doc, label, () => press(step));
    button.slot.setAttribute('aria-label', label);
    // The press that brings the block to the top dims the button, and the focus stays on it.
    button.host.setAttribute('focusable-when-disabled', '');
    row.append(button.host);
    return { ...button, label, sign, step };
  });
  const sync = () => {
    const { section, frame = '', selected = [] } = editor, shut = locked(editor);
    row.hidden = editor.selected !== undefined && selected.length !== 1;
    for (const { setDisabled, step } of buttons) setDisabled(shut || atEdge(section, frame, selected, step));
  };
  const Observer = win?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributeFilter: ['readonly', 'draft-saving', 'frame'] });
  for (const type of ['select', 'ops']) editor.addEventListener(`bp-agility:${type}`, sync);
  for (const size of [room, tight]) size?.addEventListener?.('change', changed);
  sync();

  return (wide, column) => {
    const inForm = column || Boolean(tight?.matches), phone = !wide && !inForm;
    const signs = !inForm && !(wide && room?.matches), home = inForm ? form : phone ? name : line;
    const before = home.querySelector(`:scope > ${inForm ? '[data-slot=agility-place-toggle]'
      : phone ? 'ui-popover-trigger' : '[aria-label=Details]'}`);
    for (const { slot, label, sign } of buttons) {
      const words = signs ? sign : label;
      if (slot.textContent !== words) slot.textContent = words;
      slot.style.paddingInline = signs ? `calc(var(--ui-spacing) * ${phone ? 2 : 3})` : '';
    }
    // In the form the text may be so large that the two words have no room side by side: then one goes under the other.
    row.style.cssText = `display:flex;${inForm ? 'flex:0 1 auto;min-width:0;flex-wrap:wrap' : 'flex:none'};`
      + `gap:${signs ? '0' : '0.5rem'}`;
    name.style.gap = phone ? '0.375rem' : '0.75rem';
    if (row.parentElement === home && row.nextSibling === before) return;
    const held = /** @type {HTMLElement | null} */ (row.contains(doc.activeElement) ? doc.activeElement : null);
    home.insertBefore(row, before);
    held?.focus({ preventScroll: true });
  };
}
