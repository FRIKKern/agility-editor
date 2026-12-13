// The Terminal preview's box follows the block its frame names (#576). Moved out of preview-dock.js, which mounts it.

/**
 * Stepping through the Terminal preview (Tab, the arrows, Next block) moves its heavy border, and the frame scrolls
 * only itself (`reveal`, tui-preview-panel.js). In a box capped at a few lines, "Block 4 of 4" showed blocks 2-3.
 * So when the frame's block changes, the box scrolls by the least that shows that pane whole, with its ring's room;
 * a pane taller than the box starts at its top. Opening the preview moves nothing. The scroll is instant, as every
 * scroll here is, so there is no motion to reduce. Observed after `holdFocus`, so its anchoring runs first.
 * @param {HTMLElement} region @param {Window & typeof globalThis} view @param {number} room the ring's, in px
 */
export function followBlock(region, view, room) {
  new view.MutationObserver((records) => {
    const pre = records.findLast(({ target, oldValue }) => oldValue !== null
      && oldValue !== /** @type {HTMLElement} */ (target).dataset.focusBlock)?.target;
    const pane = pre && !region.hidden && paneRect(/** @type {HTMLElement} */ (pre));
    if (!pane) return;
    const box = region.getBoundingClientRect().top + region.clientTop;
    const top = box + room, bottom = box + region.clientHeight - room;
    const by = pane.top < top ? pane.top - top : Math.max(0, Math.min(pane.bottom - bottom, pane.top - top));
    if (Math.abs(by) >= 1) region.scrollTop += by;
  }).observe(region, { attributeFilter: ['data-focus-block'], attributeOldValue: true, subtree: true });
}

/**
 * Where the frame's heavy pane is, from its top corner (┏) to its last (┛), cut to the frame's own view: none
 * without one. A range over the text, as the panel draws art into the frame too.
 * @param {HTMLElement} pre @returns {{ top: number, bottom: number } | undefined}
 */
function paneRect(pre) {
  const doc = pre.ownerDocument, range = doc.createRange(), walk = doc.createTreeWalker(pre, 4);
  let start = false, end = false;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.nodeValue ?? '', at = start ? -1 : text.indexOf('\u250f'), last = text.lastIndexOf('\u251b');
    if (at >= 0) range.setStart(node, at);
    start ||= at >= 0;
    if (start && last >= 0) range.setEnd(node, last + 1);
    end ||= start && last >= 0;
  }
  if (!end || !range.getBoundingClientRect) return undefined;
  const { top, bottom } = range.getBoundingClientRect();
  if (pre.scrollHeight <= pre.clientHeight) return { top, bottom };
  const shown = pre.getBoundingClientRect().top + pre.clientTop;
  return { top: Math.max(top, shown), bottom: Math.min(bottom, shown + pre.clientHeight) };
}
