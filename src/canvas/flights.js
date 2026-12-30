// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: the Layers list's row, whose copy flies home over the others and is removed as it arrives. Here the block's
// own words fly, on paper of their own, and what makes room for them flies with them: all begin, move and end as one.
// Nothing of it is left once they are there, nor when a hand takes the block or the page is drawn anew before that.
import { MOTION } from './motion.js';

/** `there`: its place, once it has come there by itself. @typedef {{ carried: boolean, end: () => void,
 *   there?: import('./held-blocks.js').Edges }} Flight */
/** @type {WeakMap<Element, Flight>} */ const flights = new WeakMap();

/** Whether it is on its way from the hand, and so lies over the others. @param {Element} node */
export const isCarried = (node) => flights.get(node)?.carried === true;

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
 * @param {import('./held-blocks.js').Edges} to where its place is @param {HTMLElement} [sheet] the paper under its words */
export function takeOff(node, content, x, y, carried, to, sheet) {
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
    for (const run of runs) run.cancel();
  };
  /** @type {Flight} */ const flight = { carried, end };
  flights.set(node, flight);
  // The browser tells of it before it draws the frame where they are there.
  runs[0].onfinish = () => { flight.there = to; end(); };
}
