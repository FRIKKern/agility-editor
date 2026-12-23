// After a press on the page nothing moves and nothing comes up until its double-click can no longer happen: a second
// press must find the words where the first one did. The one place that knows when that is, for the panel
// (panel-away.js), and for the scroll that brings a block chosen by finger clear of it (block-inspector-row.js).
// - By mouse a double-click needs the same spot: it is over once the pointer has moved. Let go where the panel itself
//   comes up, or just over it, the pointer must have left that place too: the panel doesn't come up under it.
// - A finger leaves no pointer to follow, and a pen hovers: it is over a moment after they are lifted.
// - A press beside the page: once it is let go, and has done what it does.
// - A key, a wheel, or a press without a pointer (a screen reader's, a voice user's): at once. Not while a block is
//   carried or its size pulled: Shift and Alt belong to that, and a wheel brings the page along.
import { GHOST } from './inspector-low.js';

/** How far a pointer moves to be on its way somewhere, in px, and how long a second tap may take, in ms. */
export const MOVED = 8, SECOND_TAP = 500;
/** So far over the panel's place the mouse is still beside it, in px: a small move takes it there. */
const BESIDE = 24;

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
  let x = 0, y = 0, moved = false, page = false, mouse = false;
  /** @type {Element | undefined} */ let comes;
  /** Whether a place in the window is where the panel comes up: asked anew each time, as its form may open with the
   * block. @param {number} left @param {number} top @param {number} [over] so far over it counts too */
  const inIt = (left, top, over = 0) => {
    const box = comes?.getBoundingClientRect();
    return Boolean(box && left >= box.left && left <= box.right && top >= box.top - over && top <= box.bottom);
  };
  /** @type {number | undefined} */ let timer;
  const end = (/** @type {Event | undefined} */ event = undefined) => {
    win?.clearTimeout(timer);
    if (!press) return;
    press = '';
    tell(event);
  };
  const tell = (/** @type {Event | undefined} */ event) => { for (const run of runs) run(event?.type); };
  const on = (/** @type {string} */ type, /** @type {(event: any) => void} */ run) =>
    win?.addEventListener(type, run, { capture: true, passive: true });
  on('pointerdown', ({ target, clientX, clientY, pointerType }) => {
    win?.clearTimeout(timer);
    page = Boolean(editor.querySelector('[data-slot=agility-canvas]')?.contains(target));
    mouse = page && pointerType === 'mouse';
    [press, x, y, moved] = ['down', clientX, clientY, false];
  });
  on('pointermove', ({ clientX, clientY, pointerType, buttons }) => {
    // The right button's menu can take the release.
    if (press === 'down' && pointerType === 'mouse' && !buttons) press = 'up';
    if (!press || Math.hypot(clientX - x, clientY - y) < MOVED) return;
    moved = true;
    if (press === 'up' && pointerType === 'mouse' && !(mouse && inIt(x, y, BESIDE) && inIt(clientX, clientY))) end();
  });
  // The mouse goes out of the window, as at its foot. A finger leaves the page each time it is lifted.
  on('pointerleave', ({ target, pointerType }) => {
    if (pointerType === 'mouse' && press === 'up' && target === editor.ownerDocument.documentElement) end();
  });
  on('pointerup', ({ pointerType, clientX, clientY }) => {
    if (press !== 'down') return;
    [press, x, y] = ['up', clientX, clientY];
    const under = mouse && inIt(x, y);
    // Once a drag has landed, or the click is through.
    if (!page || (moved && !under)) timer = win?.setTimeout(() => end());
    else if (pointerType !== 'mouse') timer = win?.setTimeout(() => end(), SECOND_TAP);
  });
  // A press without a pointer has no count.
  on('click', ({ detail }) => { if (!detail) end(); });
  const carries = () => press === 'down' && Boolean(editor.querySelector(GHOST));
  // Also when it is over, and the panel waits for something else (panel-away.js).
  on('keydown', (event) => {
    if (carries()) return;
    const was = mouse;
    mouse = false;
    if (press) end(event);
    else if (was) tell(event);
  });
  on('pointercancel', end);
  on('wheel', (event) => { if (!carries()) end(event); });
  on('blur', ({ target }) => { if (target === win) end(); });
  const rest = { resting: () => press !== '', over: (/** @type {Run} */ run) => { runs.push(run); },
    keepOff: (/** @type {Element} */ part) => { comes = part; }, byMouse: () => mouse };
  rests.set(editor, rest);
  return rest;
}
