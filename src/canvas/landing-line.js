// Where a carried block goes in an article: a line there. In between two others it lies level, as wide as the dashed
// outline of the place the block left, so it is seen on both sides of what is in the hand. Carried to the side, the
// line stands at the block's new left side, as tall as that outline. A picture in the hand would cover it, so then it
// lies over the picture, with a narrow edge of the page's own paper. Over words it would look as if they were struck
// out: a level line lies under their sheet, and where that is wider than the outline the line comes out on both sides.
// An upright one comes out above and below.
// A place that is out of sight, as when a tall picture reaches below the window, has its line along the edge of what is
// seen, and over the page.
import { PAPER } from './prose.js';
import { inSight } from './in-sight.js';

/** `LEAST`: how much of an upright line must be seen. */
const THICK = 3, EDGE = 2, LEAST = 24;

/** @typedef {{ left: number, top: number, width: number, height: number }} Line in the window */

/** The line where it can be seen: nearest to its place, so it goes on from there without a jump when the page scrolls.
 * @param {Line} line @param {{ top: number, bottom: number }} sight @param {boolean} level */
function kept(line, { top, bottom }, level) {
  const from = top + EDGE, to = bottom - EDGE;
  if (level) return { ...line, top: Math.max(from, Math.min(line.top, to - THICK)) };
  const least = Math.min(LEAST, line.height), start = Math.max(from, Math.min(line.top, to - least));
  return { ...line, top: start, height: Math.max(least, Math.min(line.top + line.height, to) - start) };
}

/** Each box (./ghosts.js) stands where the line does, and only the line of it is seen. Nothing is seen while the drop
 * would leave the block where it is, as while the hand is outside the window.
 * @param {import('./pointer.js').Press} press @param {boolean} stays
 * @param {number[]} sides how far to the side each block goes, in px */
export function landingLine({ slot, blockId, previews, context, hold }, stays, sides) {
  const own = context.section.blocks.findIndex(({ id }) => id === blockId), before = !!slot && slot.index < own;
  const home = stays || previews.some(({ node }) => node === slot?.node);
  previews.forEach(({ ghost, node }, i) => {
    const lines = /** @type {HTMLElement[]} */ ([ghost?.firstElementChild,
      hold?.above.querySelector(`[data-landing="${i}"]`)].filter(Boolean));
    if (ghost) ghost.style.visibility = home ? 'hidden' : '';
    if (home || (slot && i) || !hold) { for (const line of lines) line.remove(); return; }
    const box = (slot?.node ?? node).getBoundingClientRect(), half = THICK / 2;
    /** @type {Line} */ const line = slot
      ? { left: box.left, top: box.top + (before ? 0 : box.height) - half, width: box.width, height: THICK }
      : { left: box.left + sides[i] - half, top: box.top, width: THICK, height: box.height };
    const sight = inSight(hold.above, line.left + line.width / 2), seen = kept(line, sight, !!slot);
    // Over a picture an upright line ends where the bars begin. Else the bars cover it, and some of it must be seen.
    const some = Math.min(line.top + line.height, sight.bottom) - Math.max(line.top, sight.top);
    const away = slot || hold.pictures ? seen.top !== line.top || seen.height !== line.height
      : some < Math.min(LEAST, line.height);
    const beside = slot && hold.beside, over = away || (hold.pictures && !beside);
    hold.lay(!!beside);
    // How much further than its place the line reaches.
    const left = beside ? Math.max(0, line.left - beside.left) : 0;
    const right = beside ? Math.max(0, beside.right - line.left - line.width) : 0;
    const parent = over ? hold.above : ghost;
    let drawn = lines.find((each) => each.parentElement === parent);
    for (const each of lines) if (each !== drawn) each.remove();
    // The line lies on the page: it is drawn once for each place, and goes with the page when that scrolls. Along the
    // edge of what is seen it stays in the window.
    const place = slot ? `${slot.index} ${before}` : `side ${sides[i]}`;
    const at = away ? `${place} ${seen.left} ${seen.top} ${seen.height}` : place;
    if (!parent || drawn?.dataset.at === at) return;
    if (!drawn) {
      drawn = hold.above.ownerDocument.createElement('div');
      drawn.dataset.landing = `${i}`;
      parent.append(drawn);
    }
    // Where it lies over something it always has an edge. Else only where an app shows a scene behind the page.
    const edge = `box-shadow:0 0 0 ${EDGE}px var(--agility-ground, ${over ? PAPER : 'transparent'});`;
    const [up, down] = hold.past[i] ?? [0, 0];
    let where = `top:${-up}px;bottom:${-down}px;width:${THICK}px;left:${-half}px`;
    if (slot) where = `left:${-left}px;right:${-right}px;height:${THICK}px;${before ? 'top' : 'bottom'}:${-half}px`;
    if (over) {
      const from = away ? { left: 0, top: 0 } : hold.above.getBoundingClientRect();
      where = `left:${seen.left - left - from.left}px;top:${seen.top - from.top}px;`
        + `width:${seen.width + left + right}px;height:${seen.height}px`;
    }
    drawn.dataset.at = at;
    drawn.style.cssText = `position:${away ? 'fixed' : 'absolute'};background:var(--ui-ring-border);`
      + `border-radius:2px;${edge}${where}`;
  });
}
