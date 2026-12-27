// A finger that swipes over a block scrolls the page. One that has rested on it first carries it, as in Fluid.
// The browser scrolls by a finger as layout.css lets it, unless its `touchmove` is refused, and then takes the finger
// from the canvas with a `pointercancel`. So pointer.js lets a swipe go at its first real move: a block in the hand
// would be seen for a moment, and count as carried (../chrome/scrolled-away.js).

/** How long a finger rests before it carries, in ms. Fluid's own. */
export const HOLD = 100;
/** These are for pulling and nothing else, so they need no rest. */
const AT_ONCE = '[data-resize], [data-grip]';

/** Whether the pointer that went down with `down` has the block by the time of a later event. A mouse and a pen have
 * it at once. @param {PointerEvent} down @returns {(later: Event) => boolean} */
export function restOf({ pointerType, target, timeStamp }) {
  const waits = pointerType === 'touch' && !(/** @type {Element} */ (target).closest(AT_ONCE));
  return (later) => !waits || later.timeStamp - timeStamp >= HOLD;
}

/** @type {WeakMap<Element, () => unknown>} */ const presses = new WeakMap();
/** @param {Element | null} canvas */
export const inHand = (canvas) => Boolean(canvas && presses.get(canvas)?.());

/** Keeps the page still under a finger that carries a block or pulls its size. The canvas always listens: Safari asks
 * who does before the finger is down. @param {HTMLElement} canvas
 * @param {() => { state: unknown, rests: (later: Event) => boolean } | null} press */
export function holdPage(canvas, press) {
  presses.set(canvas, press);
  canvas.addEventListener('touchmove', (ev) => {
    const now = press();
    if (now?.state && now.rests(ev) && ev.cancelable) ev.preventDefault();
  }, { passive: false });
}
