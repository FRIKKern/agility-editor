// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: autoScroll. A block held near the lower or upper visible edge scrolls the page. There it goes 10 px every
// 70 ms, from 60 px below and 40 px above; here it begins as fast, goes on with every frame that is drawn, and faster
// the nearer the edge the pointer is. It is the hand that does it, so it does so too for who asked for less motion.
import { MOTION } from './motion.js';

/** @param {HTMLElement} canvas it scrolls no further than this, whatever stands under it on the page
 * @param {() => { clientY: number } | null} pointer null once it is over */
export function edgeScroll(canvas, pointer) {
  const doc = canvas.ownerDocument, win = doc.defaultView;
  let last = 0, asked = false;
  /** How fast, down the page or up it, in px a second. */
  const speed = () => {
    const at = pointer(), eye = win?.visualViewport, start = eye?.offsetTop ?? 0;
    // Keep the window's edge if only a horizontal scrollbar takes space. A keyboard leaves less in sight.
    const full = eye?.scale === 1 && start === 0 && Math.round(eye.height) === doc.documentElement?.clientHeight;
    const high = full ? win.innerHeight : eye?.height ?? win?.innerHeight ?? 0;
    if (!at || !high) return 0;
    const { edgeBelow, edgeAbove, scrollFrom, scrollTo } = MOTION;
    const lower = start + high - edgeBelow;
    const below = Math.min(1, (at.clientY - lower) / edgeBelow);
    const above = Math.min(1, (start + edgeAbove - at.clientY) / edgeAbove), into = Math.max(below, above);
    const { top, bottom } = into > 0 ? canvas.getBoundingClientRect() : { top: 0, bottom: 0 };
    if (into <= 0 || (below > above ? bottom <= lower : top >= start + 2 * edgeAbove)) return 0;
    return (scrollFrom + (scrollTo - scrollFrom) * into * into) * (below > above ? 1 : -1);
  };
  const step = (/** @type {number} */ now) => {
    asked = false;
    const v = speed(), was = win?.scrollY;
    if (!v || !win) { last = 0; return; }
    // The first frame, and one after a pause, count as one of 60 a second.
    const took = last && now - last < 100 ? now - last : 1000 / 60;
    last = now;
    win.scrollBy({ top: v * took / 1000, behavior: 'instant' });
    if (win.scrollY === was && took > 12) { last = 0; return; }
    ask();
  };
  function ask() {
    if (asked || !win?.requestAnimationFrame) return;
    asked = true;
    win.requestAnimationFrame(step);
  }
  /** The pointer has moved. */
  return () => { if (speed()) ask(); };
}
