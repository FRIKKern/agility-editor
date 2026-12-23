// After a press on the page nothing moves and nothing comes up until its double-click can no longer happen: a second
// press must find the words where the first one did. The one place that knows when that is, for the panel
// (panel-away.js), for the scroll that brings a chosen block clear of it (block-inspector-row.js), and for whatever
// else opens a text by a press.
// - By mouse a double-click needs the same spot: it is over once the pointer has moved.
// - A finger leaves no pointer to follow: it is over a moment after the finger is up.
// - A press beside the page: once it is let go, and has done what it does.
// - A key, a wheel, or a press without a pointer (a screen reader's, a voice user's): at once.

/** How far a pointer moves to be on its way somewhere, in px, and how long a second tap may take, in ms. */
export const MOVED = 8, SECOND_TAP = 500;

/** @typedef {(type?: string) => void} Run `type`: of the event that ended it, if one did */
/** @typedef {{ resting: () => boolean, over: (run: Run) => void }} Rest `over`: runs each time it is over */
/** @type {WeakMap<Element, Rest>} */ const rests = new WeakMap();

/** @param {Element} editor @returns {Rest} the same one for everybody who asks */
export function pressRest(editor) {
  const known = rests.get(editor);
  if (known) return known;
  const win = editor.ownerDocument.defaultView;
  /** @type {Run[]} */ const runs = [];
  /** @type {'' | 'down' | 'up'} */ let press = '';
  let x = 0, y = 0, moved = false, page = false;
  /** @type {number | undefined} */ let timer;
  const end = (/** @type {Event | undefined} */ event = undefined) => {
    win?.clearTimeout(timer);
    if (!press) return;
    press = '';
    for (const run of runs) run(event?.type);
  };
  const on = (/** @type {string} */ type, /** @type {(event: any) => void} */ run) =>
    win?.addEventListener(type, run, { capture: true, passive: true });
  on('pointerdown', ({ target, clientX, clientY }) => {
    win?.clearTimeout(timer);
    page = Boolean(editor.querySelector('[data-slot=agility-canvas]')?.contains(target));
    [press, x, y, moved] = ['down', clientX, clientY, false];
  });
  on('pointermove', ({ clientX, clientY }) => {
    if (!press || Math.hypot(clientX - x, clientY - y) < MOVED) return;
    moved = true;
    if (press === 'up') end();
  });
  on('pointerup', ({ pointerType }) => {
    if (press !== 'down') return;
    press = 'up';
    if (moved || !page) timer = win?.setTimeout(() => end()); // once a drag has landed, or the click is through
    else if (pointerType !== 'mouse') timer = win?.setTimeout(() => end(), SECOND_TAP);
  });
  // A press without a pointer has no count.
  on('click', ({ detail }) => { if (!detail) end(); });
  for (const type of ['keydown', 'pointercancel', 'wheel']) on(type, end);
  on('blur', ({ target }) => { if (target === win) end(); });
  const rest = { resting: () => press !== '', over: (/** @type {Run} */ run) => { runs.push(run); } };
  rests.set(editor, rest);
  return rest;
}
