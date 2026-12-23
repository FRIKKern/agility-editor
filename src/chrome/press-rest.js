// After a press on the page nothing moves and nothing comes up until its double-click can no longer happen: a second
// press must find the words where the first one did. The one place that knows when that is, for the panel
// (panel-away.js), and for the scroll that brings a block chosen by finger clear of it (block-inspector-row.js).
// - By mouse a double-click needs the same spot: it is over once the pointer has moved. Where the panel itself comes up
//   the pointer must have left its place too: it never comes up under the mouse.
// - A finger leaves no pointer to follow: it is over a moment after the finger is up.
// - A press beside the page: once it is let go, and has done what it does.
// - A key, a wheel, or a press without a pointer (a screen reader's, a voice user's): at once.

/** How far a pointer moves to be on its way somewhere, in px, and how long a second tap may take, in ms. */
export const MOVED = 8, SECOND_TAP = 500;

/** @typedef {(type?: string) => void} Run `type`: of the event that ended it, if one did */
/** @typedef {{ resting: () => boolean, over: (run: Run) => void, keepOff: (part: Element) => void,
 *   byMouse: () => boolean }} Rest `over`: runs each time it is over. `keepOff`: what comes up then. `byMouse`: whether
 * a press on the page with the mouse is the last the author did, but for scrolling */
/** @type {WeakMap<Element, Rest>} */ const rests = new WeakMap();

/** @param {Element} editor @returns {Rest} the same one for everybody who asks */
export function pressRest(editor) {
  const known = rests.get(editor);
  if (known) return known;
  const win = editor.ownerDocument.defaultView;
  /** @type {Run[]} */ const runs = [];
  /** @type {'' | 'down' | 'up'} */ let press = '';
  let x = 0, y = 0, moved = false, page = false, mouse = false, low = false;
  /** @type {Element | undefined} */ let comes;
  /** Whether a place in the window is where the panel comes up. @param {number} left @param {number} top */
  const inIt = (left, top) => {
    const box = comes?.getBoundingClientRect();
    return Boolean(box && left >= box.left && left <= box.right && top >= box.top && top <= box.bottom);
  };
  /** @type {number | undefined} */ let timer;
  const end = (/** @type {Event | undefined} */ event = undefined) => {
    win?.clearTimeout(timer);
    if (!press) return;
    press = '';
    for (const run of runs) run(event?.type);
  };
  const on = (/** @type {string} */ type, /** @type {(event: any) => void} */ run) =>
    win?.addEventListener(type, run, { capture: true, passive: true });
  on('pointerdown', ({ target, clientX, clientY, pointerType }) => {
    win?.clearTimeout(timer);
    page = Boolean(editor.querySelector('[data-slot=agility-canvas]')?.contains(target));
    mouse = page && pointerType === 'mouse';
    [press, x, y, moved, low] = ['down', clientX, clientY, false, mouse && inIt(clientX, clientY)];
  });
  on('pointermove', ({ clientX, clientY }) => {
    if (!press || Math.hypot(clientX - x, clientY - y) < MOVED) return;
    moved = true;
    if (press === 'up' && !(low && inIt(clientX, clientY))) end();
  });
  // The mouse goes out of the window, as at its foot. A finger leaves the page each time it is lifted.
  on('pointerleave', ({ target, pointerType }) => {
    if (pointerType === 'mouse' && press === 'up' && target === editor.ownerDocument.documentElement) end();
  });
  on('pointerup', ({ pointerType }) => {
    if (press !== 'down') return;
    press = 'up';
    if (moved || !page) timer = win?.setTimeout(() => end()); // once a drag has landed, or the click is through
    else if (pointerType !== 'mouse') timer = win?.setTimeout(() => end(), SECOND_TAP);
  });
  // A press without a pointer has no count.
  on('click', ({ detail }) => { if (!detail) end(); });
  on('keydown', () => { mouse = false; });
  for (const type of ['keydown', 'pointercancel', 'wheel']) on(type, end);
  on('blur', ({ target }) => { if (target === win) end(); });
  const rest = { resting: () => press !== '', over: (/** @type {Run} */ run) => { runs.push(run); },
    keepOff: (/** @type {Element} */ part) => { comes = part; }, byMouse: () => mouse };
  rests.set(editor, rest);
  return rest;
}
