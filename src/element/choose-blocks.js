// In an article, Shift+Up and Shift+Down choose more blocks, as in other programs. The end that moves is the one
// away from where the author began, so the opposite key takes the last chosen block back. A free grid keeps
// Shift+arrows for the size, and an article's size is changed with the handles and in Layout.
import { selectionFocusTarget } from '../canvas/grid.js';
import { wideFlow } from '../canvas/frames.js';

/** @typedef {import('../model/types.js').Section} Section */

/** The selection after one step, the end that moved and where the author began; null when no block is left that
 * way. Blocks chosen with a gap between them keep the gap: the key adds the one beyond the last, or the first.
 * @param {string[]} order @param {string[]} ids @param {number} step @param {string} began */
export function chooseStep(order, ids, step, began) {
  const at = order.flatMap((id, i) => ids.includes(id) ? [i] : []);
  const low = at[0], high = at[at.length - 1], run = high - low === at.length - 1;
  const start = run && order[high] === began ? high : run && order[low] === began ? low : step > 0 ? low : high;
  const end = start === low ? high : low;
  if (at.length > 1 && run && (start === low) === (step < 0)) {
    return { ids: ids.filter(id => id !== order[end]), end: order[end + step], began: order[start] };
  }
  const next = order[(step > 0 ? high : low) + step];
  return next === undefined ? null : { ids: [...ids, next], end: next, began: order[start] };
}

/** @param {(text: string) => void} say @returns {(ev: import('./keyboard.js').Key, state: { section: Section,
 *   ids: string[], movable: boolean }) => boolean} whether the key was taken */
export function blockChooser(say) {
  let began = '';
  return (ev, { section, ids, movable }) => {
    const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
    if (!step || !ev.shiftKey || ev.altKey || ev.metaKey || ev.ctrlKey || !wideFlow(section, ids)) return false;
    // The same public door a host selects through. A key that didn't come from an editor chooses nothing.
    const editor = /** @type {import('./bp-agility.js').BpAgility | undefined} */ (
      /** @type {Partial<KeyboardEvent>} */ (ev).currentTarget);
    const canvas = /** @type {HTMLElement | null} */ (editor?.querySelector?.('[data-slot="agility-canvas"]'));
    if (!canvas) return false;
    const next = chooseStep(section.blocks.map(block => block.id), ids, step, began);
    if (!next) { say(`The ${step < 0 ? 'first' : 'last'} block is already selected.`); return true; }
    began = next.began;
    editor.select(next.ids);
    // The block just reached takes focus, which also brings it into the window.
    selectionFocusTarget(canvas, next.end, null)?.focus();
    const count = next.ids.length;
    say(count < 2 ? '1 block selected.'
      : `${count} blocks selected.${movable ? ' Alt+Up or Alt+Down moves them together.' : ''}`);
    return true;
  };
}
