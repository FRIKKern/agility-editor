// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: the Layers list's row, whose copy flies home over the others and is removed as it arrives. Here the block's
// own words fly, on paper of their own, and what makes room for them flies with them: all begin, move and end as one.
// Nothing of it is left once they are there, nor when a hand takes the block or the page is drawn anew before that.
import { MOTION } from './motion.js';

/** @typedef {{ carried: boolean, end: () => void, resume: () => (to: HTMLElement) => void }} Flight */
/** @type {WeakMap<Element, Flight>} */ const flights = new WeakMap();

/** What it is on now. @param {Element} node */
export const flightOf = (node) => flights.get(node);
/** It is at its place at once. @param {Element} node */
export const endFlight = (node) => flights.get(node)?.end();
/** All are: before they are measured anew, and before the page is drawn round an open text, whose block stays.
 * @param {HTMLElement} canvas */
export const endFlights = (canvas) => canvas.querySelectorAll('[data-slot="agility-block"]').forEach(endFlight);

/** `content` of the block `node` goes from `x` and `y` px beside its place to its place.
 * @param {HTMLElement} node @param {HTMLElement} content @param {number} x @param {number} y @param {boolean} carried
 * @param {HTMLElement} [sheet] the paper under its words @param {CSSNumberish | null} [start] */
export function takeOff(node, content, x, y, carried, sheet, start) {
  // What they end as stays until all of it is taken away together.
  const how = { duration: MOTION.makeRoom, easing: MOTION.ease, fill: /** @type {const} */ ('forwards') };
  const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
  // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
  // The frame round the chosen one and its handles come when it has landed.
  const frame = { borderColor: 'transparent', outlineColor: 'transparent', boxShadow: 'none' };
  const clear = { backgroundColor: 'transparent', ...carried && { zIndex: 2147483645, ...frame } };
  const runs = [content.animate(fly, how), node.animate([clear, clear], how)];
  const marks = carried ? [...node.querySelectorAll('[data-resize]')] : [];
  if (carried && node.hasAttribute('data-selected'))
    marks.push(...node.parentElement.querySelectorAll('[data-slot=agility-chosen]'));
  for (const part of marks) runs.push(part.animate([{ opacity: 0 }, { opacity: 0 }], how));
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
  if (start != null) for (const run of runs) run.startTime = start;
  flights.set(node, { carried, end, resume() {
    const time = runs[0].startTime;
    return to => takeOff(to, /** @type {HTMLElement} */ (to.firstElementChild), x, y, carried, sheet, time);
  } });
  // The browser tells of it before it draws the frame where they are there.
  runs[0].onfinish = () => {
    end();
    if (!carried || !node.hasAttribute('data-selected')) return;
    const fade = { duration: 100, easing: MOTION.ease };
    node.animate([frame, {}], fade);
    for (const part of marks) part.animate([{ opacity: 0 }, { opacity: 1 }], fade);
  };
  for (const run of runs) run.oncancel = end;
}
