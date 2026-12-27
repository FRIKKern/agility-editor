import { topRoom } from './calm-bar.js';

/** @typedef {import('./surface-parity-checks.js').Difference} Difference */
/** @typedef {{ slot: HTMLElement, blockId: string, difference: Difference }} Show */
/** @typedef {{ list: HTMLUListElement, heading: HTMLElement }} View */

/** @param {Difference} a @param {Difference} [b] */
const sameFinding = (a, b) =>
  b && a.message === b.message && a.fix === b.fix && a.fieldIndex === b.fieldIndex;

/**
 * Keep an unchanged Show connected through a width or art comparison. Replacing the row
 * between pointerdown and click (or Space down and up) loses the press even if focus returns.
 * Only rows from this saved revision can be reused. A save replaces the list in one go.
 * @template {Show} Button
 * @param {HTMLUListElement} list @param {Difference[]} differences
 * @param {Map<HTMLElement, Button>} old @param {Button[]} buttons
 * @param {(difference: Difference) => HTMLLIElement} make
 */
export function updateRows(list, differences, old, buttons, make) {
  list.hidden = !differences.length;
  if (!old.size) return list.replaceChildren(...differences.map(make));
  const rows = /** @type {HTMLElement[]} */ ([...list.children]);
  differences.forEach((difference, index) => {
    const row = rows[index], button = old.get(row);
    if (button && button.blockId === difference.blockId && sameFinding(difference, button.difference)) {
      buttons.push(button);
    } else if (row) row.replaceWith(make(difference));
    else list.append(make(difference));
  });
  for (const row of rows.slice(differences.length)) row.remove();
}

/** @param {View} view @param {Show[]} buttons @param {Show} [previous] */
export function restoreListFocus(view, buttons, previous) {
  const fresh = buttons.filter(({ slot }) => view.list.contains(slot));
  const same = fresh.filter(({ blockId }) => blockId === previous?.blockId);
  const exact = same.find(({ difference }) => sameFinding(difference, previous?.difference));
  const target = exact?.slot ?? same[0]?.slot ?? fresh[0]?.slot ?? view.heading;
  target.focus();
}

/** Capture the finding and its row before Web hides this preview.
 * @param {View} view @param {Show[]} buttons @param {Difference} difference */
export function rememberDifference({ list, heading }, buttons, difference) {
  const original = buttons.find((button) => list.contains(button.slot) && button.difference === difference)?.slot;
  const index = [...list.children].indexOf(original?.closest('li'));

  return () => {
    const exact = list.contains(original) ? original : buttons.find((button) => list.contains(button.slot)
      && button.blockId === difference.blockId && sameFinding(button.difference, difference))?.slot;
    const position = Math.max(0, Math.min(index, list.children.length - 1));
    const row = /** @type {HTMLElement | null} */ (list.children.item(position));
    const nearest = /** @type {HTMLElement | null} */ (row?.querySelector('[data-slot=button]')) ?? row;
    const target = exact ?? nearest ?? heading;
    if (target === row) row.tabIndex = -1;
    target.focus(/** @type {FocusOptions} */ ({ focusVisible: true, preventScroll: true }));
    const { top, bottom } = target.getBoundingClientRect();
    const view = target.ownerDocument.defaultView, viewHeight = view?.innerHeight ?? 0;
    const block = top < (view ? topRoom(view) : 0) + 4 || bottom > viewHeight - 4 ? 'center' : 'nearest';
    target.scrollIntoView?.({ block, inline: 'nearest', behavior: 'instant' });
    if (exact) return;
    return nearest ? 'The previous difference is no longer listed. Focus moved to the nearest difference.'
      : 'No differences are listed. Focus moved to Differences from Web.';
  };
}
