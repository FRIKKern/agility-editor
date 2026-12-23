// Move up and Move down: the way to move a block for an author who doesn't know the handle, or can't drag. They are in
// sight as soon as a block is chosen. In the panel's line they are always in the same place at its right end, before
// Details: as words, or as two arrows in a window with less room. On a phone the arrows are between the block's name
// and + Block. In the column beside the page they are words right above Apply's row, where Layout is. The window's
// width alone decides which, not what is chosen, so they stay where the author found them.
import { atEdge } from '../canvas/step-edge.js';
import { createChromeButton } from './button.js';
import { locked } from './save-lock.js';

/** 960 px, and more as the text gets larger: room for the words beside + Block, a field and the rest of the line. */
export const ROOMY = '(width >= 60em)';

/** @typedef {Element & { moveBlock?: (step: -1 | 1) => void, readOnly: boolean, frame?: string, selected?: string[],
 *   section?: import('../model/types.js').Section | null }} Editor */

/** @param {Document} doc @param {Element} host the editor @param {HTMLElement} name the row with the block's name and
 * + Block @param {HTMLElement} line Details' row @param {HTMLElement} form Apply's row
 * @param {() => void} changed the window has other room now
 * @returns {(wide: boolean, column: boolean) => void} puts them where they belong */
export function mountMoves(doc, host, name, line, form, changed) {
  const editor = /** @type {Editor} */ (host), room = doc.defaultView?.matchMedia(ROOMY);
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-moves';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Move');
  const steps = /** @type {const} */ ([['Move up', -1, '↑'], ['Move down', 1, '↓']]);
  const buttons = steps.map(([label, step, sign]) => {
    const button = createChromeButton(doc, label, () => editor.moveBlock?.(step));
    button.slot.setAttribute('aria-label', label);
    // The press that brings the block to the top dims the button, and the focus stays on it.
    button.host.setAttribute('focusable-when-disabled', '');
    row.append(button.host);
    return { ...button, label, sign, step };
  });
  const sync = () => {
    const { section, frame = '', selected = [] } = editor, shut = locked(editor);
    row.hidden = editor.selected?.length === 0;
    for (const { setDisabled, step } of buttons) setDisabled(shut || atEdge(section, frame, selected, step));
  };
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributeFilter: ['readonly', 'draft-saving', 'frame'] });
  for (const type of ['select', 'ops']) editor.addEventListener(`bp-agility:${type}`, sync);
  room?.addEventListener?.('change', changed);
  sync();

  return (wide, column) => {
    const phone = !wide && !column, signs = !column && !(wide && room?.matches);
    const home = column ? form.parentElement : phone ? name : line;
    const before = column ? form : phone ? name.querySelector('ui-popover-trigger')
      : line.querySelector(':scope > [aria-label=Details]');
    for (const { slot, label, sign } of buttons) {
      const words = signs ? sign : label;
      if (slot.textContent !== words) slot.textContent = words;
      slot.style.paddingInline = signs ? 'calc(var(--ui-spacing) * 3)' : '';
    }
    row.style.cssText = `display:flex;flex:${column ? '1 0 100%' : 'none'};gap:${signs ? '0' : '0.5rem'}`;
    if (!home || (row.parentElement === home && row.nextSibling === before)) return;
    const held = /** @type {HTMLElement | null} */ (row.contains(doc.activeElement) ? doc.activeElement : null);
    home.insertBefore(row, before);
    held?.focus({ preventScroll: true });
  };
}
