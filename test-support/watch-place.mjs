// For scripts/dev-first-save-stays-put.test.mjs.
/** Runs in the page: writes down each frame in which `control`, or what stands above it, is somewhere else. */
export function watchPlace(/** @type {string} */ control) {
  const log = /** @type {any} */ (window).stays = { frames: [], presses: [] };
  const box = (/** @type {string} */ s) => document.querySelector(s)?.getBoundingClientRect();
  const read = () => ({ top: Math.round((box(control)?.top ?? NaN) * 10) / 10, scroll: Math.round(scrollY),
    header: Math.round(box('header')?.height ?? 0), canvas: Math.round(box('bp-agility')?.height ?? 0),
    said: document.querySelector('#status').textContent });
  addEventListener('pointerdown', (event) => log.presses.push({ on: Boolean(document.querySelector(control)
    ?.contains(/** @type {Node} */ (event.target))), ...read() }), true);
  let last = '';
  const frame = () => {
    const now = read(), key = JSON.stringify(now);
    if (key !== last) { last = key; log.frames.push(now); }
    requestAnimationFrame(frame);
  };
  frame();
}
