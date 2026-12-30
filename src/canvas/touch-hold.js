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

/** Keeps the page still under a finger that carries a block or pulls its size. The canvas always listens: Safari asks
 * who does before the finger is down. @param {HTMLElement} canvas
 * @param {() => { state: unknown, at: PointerEvent, rests: (later: Event) => boolean } | null} press
 * @param {() => void} cancel */
export function holdPage(canvas, press, cancel) {
  canvas.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary && ev.pointerType === 'touch' && press()?.at.pointerType === 'touch') cancel();
  }, true);

  // touches includes the whole page. Count only fingers that began on this canvas, even inside a shadow root.
  function onCanvas(/** @type {Touch} */ touch) {
    let node = /** @type {Node} */ (touch.target);
    while (node && !canvas.contains(node)) {
      const root = /** @type {ShadowRoot} */ (node.getRootNode());
      node = root.nodeType === 11 ? root.host : null;
    }
    return !!node;
  }
  function pinch(/** @type {TouchEvent} */ ev) {
    if (ev.touches.length > 1 && press()?.at.pointerType === 'touch'
      && Array.from(ev.touches).filter(onCanvas).length > 1) cancel();
  }
  canvas.addEventListener('touchstart', pinch, { capture: true, passive: true });
  canvas.addEventListener('touchmove', (ev) => {
    pinch(ev);
    const now = press();
    if (now?.state && now.rests(ev) && ev.cancelable) ev.preventDefault();
  }, { passive: false });
}
