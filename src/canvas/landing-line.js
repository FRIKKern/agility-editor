// Where a carried block goes in an article: a line there. In between two others it lies level, as wide as the dashed
// outline of the place the block left, so it is seen on both sides of what is in the hand. Carried to the side, the
// line stands at the block's new left side, as tall as that outline. A picture in the hand would cover it, so then it
// lies over the picture, with a narrow edge of the page's own paper.
import { PAPER } from './prose.js';

const THICK = 3, EDGE = 2;

/** Each box (./ghosts.js) stands where the line does, and only the line of it is seen. Nothing is seen while the drop
 * would leave the block where it is. @param {import('./pointer.js').Press} press @param {boolean} stays
 * @param {number[]} sides how far to the side each block goes, in px */
export function landingLine({ slot, blockId, previews, context, hold }, stays, sides) {
  const above = hold?.pictures ? hold.above : null, doc = hold?.above.ownerDocument;
  const own = context.section.blocks.findIndex(({ id }) => id === blockId), before = !!slot && slot.index < own;
  const home = slot ? previews.some(({ node }) => node === slot.node) : stays;
  previews.forEach(({ ghost, node }, i) => {
    const parent = above ?? ghost;
    let line = /** @type {HTMLElement | null | undefined} */ (above ? above.querySelector(`[data-line="${i}"]`)
      : ghost?.firstElementChild);
    if (ghost) ghost.style.visibility = home ? 'hidden' : '';
    if (home || (slot && i)) { line?.remove(); return; }
    // The line lies on the page: it is drawn once for each place, and goes with the page when that scrolls.
    const place = slot ? `${slot.index} ${before}` : `side ${sides[i]}`;
    if (!parent || !doc || line?.dataset.at === place) return;
    if (!line) {
      line = doc.createElement('div');
      line.dataset.line = `${i}`;
      parent.append(line);
    }
    let at = slot ? `left:0;right:0;height:${THICK}px;${before ? 'top' : 'bottom'}:${-THICK / 2}px`
      : `top:0;bottom:0;width:${THICK}px;left:${-THICK / 2}px`;
    if (above) {
      const box = (slot?.node ?? node).getBoundingClientRect(), from = above.getBoundingClientRect();
      const left = box.left - from.left, top = box.top - from.top;
      at = `box-shadow:0 0 0 ${EDGE}px ${PAPER};` + (slot
        ? `left:${left}px;width:${box.width}px;height:${THICK}px;top:${top + (before ? 0 : box.height) - THICK / 2}px`
        : `left:${left + sides[i] - THICK / 2}px;width:${THICK}px;height:${box.height}px;top:${top}px`);
    }
    const style = `position:absolute;background:var(--ui-ring-border);border-radius:2px;${at}`;
    line.dataset.at = place;
    line.style.cssText = style;
  });
}
