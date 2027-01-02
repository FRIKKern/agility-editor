// The place a carried block will get, open between the others.
import { ABOVE, SIDE } from './card.js';

/** @typedef {import('./card.js').Edges} Edges */

/** A tint and an edge of the page's own ink, each with its own strength, so that no colour is mixed here. In forced
 * colours only the edge is left, and has all of its. It never reaches out of the block's own box, where its neighbour
 * would cut it off. @param {Document} doc @param {Edges} box the block's own @param {Edges} at what is seen of it */
export function openPlace(doc, box, at) {
  const place = doc.createElement('div'), forced = doc.defaultView?.matchMedia?.('(forced-colors: active)').matches;
  place.dataset.slot = 'agility-place';
  place.setAttribute('aria-hidden', 'true');
  const left = at.left - SIDE - box.left, wide = at.right - at.left + 2 * SIDE;
  const top = Math.max(0, at.top - ABOVE - box.top), bottom = Math.min(box.bottom, at.bottom + ABOVE) - box.top;
  place.style.cssText = 'position:absolute;pointer-events:none;box-sizing:border-box;'
    + `width:${wide}px;height:${bottom - top}px`;
  for (const look of ['background:var(--ui-ring-border);opacity:.055',
    `border:1px solid var(--ui-ring-border);opacity:${forced ? 1 : 0.2}`]) {
    const part = doc.createElement('div');
    part.style.cssText = `position:absolute;inset:0;box-sizing:border-box;border-radius:10px;${look}`;
    place.append(part);
  }
  return { place, left, top };
}
