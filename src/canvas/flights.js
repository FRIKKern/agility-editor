// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: the Layers list's row, whose copy flies home over the others and is removed as it arrives. Here the block's
// own words fly, on paper of their own, and what makes room for them flies with them: all begin, move and end as one.
// Nothing of it is left once they are there, nor when a hand takes the block or the page is drawn anew before that.
import { MOTION } from './motion.js';

/** @typedef {import('./held-blocks.js').Edges} Edges */
/** `landed`: it came to its place, or something else broke it off. `rest`: where that place is in the window now.
 * @typedef {{ carried: boolean, end: () => void, landed?: boolean, rest: () => Edges }} Flight */
/** @type {WeakMap<Element, Flight>} */ const flights = new WeakMap();

/** What it is on now. @param {Element} node */
export const flightOf = (node) => flights.get(node);
/** It is at its place at once. @param {Element} node */
export const endFlight = (node) => flights.get(node)?.end();
/** All are: before they are measured anew, and before the page is drawn round an open text, whose block stays.
 * @param {HTMLElement} canvas */
export const endFlights = (canvas) => canvas.querySelectorAll('[data-slot="agility-block"]')
  .forEach((node) => endFlight(node));

/** `content` of the block `node` goes from `x` and `y` px beside its place to its place.
 * @param {HTMLElement} node @param {HTMLElement} content @param {number} x @param {number} y @param {boolean} carried
 * @param {{ to: Edges, box: Edges }} place its own, and that of `node` @param {HTMLElement} [sheet] the paper under
 * its words */
export function takeOff(node, content, x, y, carried, { to, box }, sheet) {
  // What they end as stays until all of it is taken away together.
  const how = { duration: MOTION.makeRoom, easing: MOTION.ease, fill: /** @type {const} */ ('forwards') };
  const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
  // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
  // The frame round the chosen one and its handles come when it has landed.
  const clear = { backgroundColor: 'transparent', ...carried && { zIndex: 2147483645, borderColor: 'transparent' } };
  const runs = [content.animate(fly, how), node.animate([clear, clear], how)];
  if (carried) for (const part of node.querySelectorAll('[data-resize]')) {
    runs.push(part.animate([{ opacity: 0 }, { opacity: 0 }], how));
  }
  if (sheet) {
    sheet.style.zIndex = '-1';
    node.append(sheet);
    // The paper is opaque all the way. Only its shadow goes, and is gone as it lies still.
    runs.push(sheet.animate(fly, how), sheet.animate([{ boxShadow: 'none' }], how));
  }
  const end = () => {
    flights.delete(node);
    sheet?.remove();
    for (const run of runs) {
      run.onfinish = run.oncancel = null;
      run.cancel();
    }
  };
  // The block itself doesn't fly, so it tells where its words will lie, also when the page has scrolled.
  const rest = () => {
    const now = node.getBoundingClientRect(), right = now.left - box.left, down = now.top - box.top;
    return { left: to.left + right, right: to.right + right, top: to.top + down, bottom: to.bottom + down };
  };
  /** @type {Flight} */ const flight = { carried, end, rest };
  flights.set(node, flight);
  const land = () => { flight.landed = true; end(); };
  // The browser tells of it before it draws the frame where they are there.
  runs[0].onfinish = land;
  for (const run of runs) run.oncancel = land;
}
