// A page with no blocks says so in the canvas, centred in a box as wide as the canvas, so it never reads as a thin
// empty frame. The words are the embed's too; a host may add what to do under them, in the same box.

export const EMPTY_PAGE = 'This page has no blocks yet.';
export const EMPTY_SLOT = 'agility-canvas-empty';
export const EMPTY_BOX_STYLE = 'grid-column: 1 / -1; min-height: 12rem; display: flex; flex-direction: column; '
  + 'gap: 0.75rem; align-items: center; justify-content: center; padding: 1rem; text-align: center';

/** @param {Document} doc @returns {HTMLElement} */
export function emptyPage(doc) {
  const box = doc.createElement('div');
  box.dataset.slot = EMPTY_SLOT;
  // Inline, as the palette's layout is: layout.css is at its byte budget.
  box.style.cssText = EMPTY_BOX_STYLE;
  const words = doc.createElement('p');
  words.style.cssText = 'margin: 0';
  words.textContent = EMPTY_PAGE;
  box.append(words);
  return box;
}
