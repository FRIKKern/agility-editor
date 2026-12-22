// How much of the window's top the pinned tools cover, asked in this one place by everything that brings something in
// at the top: the browser's own scrolling (scroll-padding), the inspector sheet's lifts, the chosen block, keyboard
// focus and the key note. Whoever brings something in asks as it moves the page: nothing here moves it afterwards.
// While the strip is hidden the answer is 0, and nothing makes room for it.

/** A focus ring with some ground round it: what is brought in under the strip keeps this clear. */
const RING = 8;
const PAD = 'scroll-padding-block-start';

/** The room taken at the window's top now, in px, with a ring's ground under it; 0 while nothing is pinned.
 * @param {Document} doc */
export const pinnedRoom = (doc) => parseFloat(doc.documentElement?.style?.getPropertyValue?.(PAD) ?? '') || 0;

/** Only the strip itself says this, as it shows and hides. A canvas scrolled to the window's top always brings the
 * strip, so while there is none the canvas itself asks for that room: it, and nothing else, stops just short of it.
 * @param {Document} doc @param {number} high 0: hidden @param {number} coming the strip a canvas at the top would bring
 * @param {HTMLElement | null} canvas */
export function setRoom(doc, high, coming, canvas) {
  for (const [node, key, room] of /** @type {const} */ ([[doc.documentElement, PAD, high],
    [canvas, 'scroll-margin-block-start', coming]])) {
    const value = room ? `${room + RING}px` : '';
    if (node && node.style.getPropertyValue(key) !== value) node.style.setProperty(key, value);
  }
}

/** @type {WeakMap<Document, () => void>} */
const places = new WeakMap();
/** The strip says how it finds its place; a part that just moved the page asks for it at once, before it measures.
 * @param {Document} doc @param {() => void} place */
export const onSettle = (doc, place) => { places.set(doc, place); };
/** @param {Document} doc */
export const settlePinned = (doc) => places.get(doc)?.();

/**
 * The press going on now. A release can happen where the page never hears of it (outside the window, in another
 * window, under a context menu), so any later sign that no button is down ends it too. Only a first finger or the
 * main button presses.
 * @param {Window} win
 */
export function trackPress(win) {
  /** @type {Node | null} */ let target = null;
  /** @type {(() => void)[]} */ const ended = [];
  const end = () => {
    if (!target) return;
    target = null;
    for (const run of ended) run();
  };
  win.addEventListener('pointerdown', (event) => {
    end();
    if (event.button === 0 && event.isPrimary !== false) target = /** @type {Node} */ (event.target);
  }, true);
  for (const type of ['pointerup', 'pointercancel', 'contextmenu', 'keydown']) win.addEventListener(type, end, true);
  win.addEventListener('pointermove', ({ buttons }) => { if (!(buttons & 1)) end(); },
    { capture: true, passive: true });
  win.addEventListener('blur', end); // the window's own: a field's blur reaches only a capture listener
  return { get target() { return target; }, onEnd: (/** @type {() => void} */ run) => { ended.push(run); } };
}
