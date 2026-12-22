// Which layout <bp-agility> shows. A `frame` attribute wins, whether the host set it or the author picked a Screen
// size. Without one the element takes the layout that fits the space its host gives it: Wide from 48em in its own
// text, 768 px at the usual 16 px (frameAt), Compact below, and it follows a resize across that. It keeps measuring
// while the attribute is set, so removing the attribute lands on the layout that fits.
import { applyOpen, whenClosed } from '../canvas/open-box.js';
import { frameAt } from '../chrome/canvas-fit.js';

/** @typedef {import('../geometry/breakpoints.js').FrameName} FrameName */
/** @typedef {HTMLElement & { frame: string,
 *   attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void }} Host */

/**
 * @param {Host} host
 * @param {() => string[]} frames the section's frames; an empty list allows every frame
 */
export function fitFrame(host, frames) {
  /** @type {FrameName} */ let fit = 'wide';
  /** @type {ResizeObserver | null} */ let observer = null;
  // An element that is not laid out (detached, hidden, no layout engine) measures 0 and keeps the layout it has.
  const measure = () => {
    const width = host.getBoundingClientRect?.().width ?? 0;
    const canvas = host.querySelector('[data-slot="agility-canvas"]');
    const next = width > 0 ? frameAt(width, canvas ?? host) : fit;
    if (next === fit) return;
    fit = next;
    // The same path as a changed `frame` attribute: finish a key run, drop a lift, render.
    if (!host.hasAttribute('frame')) host.attributeChangedCallback('frame', null, fit);
  };
  return {
    /** @returns {FrameName} */
    get frame() { return fit; },
    /** Measure now, so the first render already fits, then follow every resize. */
    observe() {
      measure();
      const Observer = host.ownerDocument?.defaultView?.ResizeObserver;
      if (!observer && Observer) (observer = new Observer(() => whenClosed(host, measure))).observe(host);
    },
    /** Stop following resizes, as when the element leaves the page; observe() starts again. */
    disconnect() { observer?.disconnect(); observer = null; },
    /** The author's Screen size pick: it sets the attribute, so it holds through any resize. False when an open form
     * can't be closed: the screen size stays. */
    pick(/** @type {string} */ next) {
      if (!applyOpen(host)) return false;
      const avail = frames();
      if (next && next !== host.frame && (!avail.length || avail.includes(next))) host.frame = next;
      return true;
    },
  };
}
