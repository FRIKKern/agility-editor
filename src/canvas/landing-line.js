// Where a carried block goes in between two others in an article: a line there, as wide as the dashed outline of the
// place it left, so it is seen on both sides of what is in the hand. A picture in the hand would cover it, so then it
// lies over the picture, with a narrow edge of the page's own paper.
import { PAPER } from './prose.js';

const THICK = 3, EDGE = 2;

/** The box (./ghosts.js) stands over the block whose place is taken. Seen of it is the line alone, on the side where
 * the carried block goes in, and nothing over its own place. @param {import('./pointer.js').Press} press */
export function landingLine({ slot, blockId, previews, context, hold }) {
  const [{ ghost }] = previews;
  const over = hold?.pictures ?? false;
  const known = /** @type {HTMLElement | null | undefined} */ (over ? hold?.above.firstElementChild
    : ghost?.firstElementChild);
  // Not between two others any more, as when the hand turns sideways: the drop doesn't go there.
  if (!ghost || !slot) { known?.remove(); return; }
  const own = context.section.blocks.findIndex(({ id }) => id === blockId), before = slot.index < own;
  const doc = ghost.ownerDocument, editor = ghost.parentElement?.parentElement;
  const line = known ?? doc.createElement('div');
  if (!known) (over ? hold?.above : ghost)?.append(line);
  const home = previews.some(({ node }) => node === slot.node), at = home ? 'none' : `${slot.index} ${before}`;
  if (line.dataset.at === at || !editor) return;
  line.dataset.at = at;
  line.style.cssText = `position:absolute;height:${THICK}px;background:var(--ui-ring-border);border-radius:2px;`
    + (home ? 'display:none;' : '');
  if (!over) {
    line.style.cssText += `left:0;right:0;${before ? 'top' : 'bottom'}:${-THICK / 2}px`;
    return;
  }
  // From where the page begins, so the line goes with it when it scrolls.
  const box = slot.node.getBoundingClientRect(), from = line.parentElement?.getBoundingClientRect() ?? box;
  line.style.cssText += `left:${box.left - from.left}px;width:${box.width}px;box-shadow:0 0 0 ${EDGE}px ${PAPER};`
    + `top:${(before ? box.top : box.bottom) - from.top - THICK / 2}px`;
}
