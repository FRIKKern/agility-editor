/** Room kept between a block and the panel, in px. */
const GAP = 8;

/** The form that opened may lie over the block it is about: the page scrolls the block clear of it. The block just
 * chosen isn't marked yet. @param {Document} doc @param {Element} editor @param {Element} aside */
export function scrollClear(doc, editor, aside) {
  const win = doc.defaultView;
  const [id] = /** @type {{ selected?: string[] }} */ (/** @type {unknown} */ (editor)).selected ?? [];
  const block = [...editor.querySelectorAll('[data-slot=agility-block]')]
    .find((node) => node.getAttribute('data-block-id') === id)?.getBoundingClientRect();
  if (!block || !win) return;
  const top = parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0;
  const over = block.bottom + GAP - aside.getBoundingClientRect().top;
  if (over > 0) win.scrollBy({ top: Math.max(0, Math.min(over, block.top - top - GAP)), behavior: 'instant' });
}
