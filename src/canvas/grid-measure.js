// The drawn grid as numbers for a drag: its tracks, where the pointer is on it, and how far a block has been carried.
import { dragAxis } from '../core/gesture/drag-axis.js';
import { snapshot } from '../geometry/snapshot.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {Pick<PointerEvent, 'clientX' | 'clientY' | 'shiftKey' | 'altKey'>} Point */
/** @typedef {{ x: number, y: number, shift?: boolean, alt?: boolean }} At */

// Taken once at load, so a page that replaces Number.isFinite later cannot let an Infinity row step through.
const isFiniteNumber = Number.isFinite;

const pixels = (/** @type {string} */ s) => Number.parseFloat(s) || 0;
const tracks = (/** @type {string} */ s) => s.trim().split(/\s+/).filter((v) => v.endsWith('px')).map(pixels);

/** Read the rendered grid, including its inset. Client coordinates are relative to the current grid origin. */
export function measureGrid(/** @type {HTMLElement} */ canvas) {
  const css = canvas.ownerDocument.defaultView.getComputedStyle(canvas);
  const cols = tracks(css.gridTemplateColumns), rows = tracks(css.gridTemplateRows);
  if (cols.length !== Number(canvas.dataset.cols) || !rows.length) return null;
  const borderX = pixels(css.borderLeftWidth), borderY = pixels(css.borderTopWidth);
  const insetX = pixels(css.paddingLeft), insetY = pixels(css.paddingTop);
  const grid = snapshot({ left: 0, cols, rows, columnGap: pixels(css.columnGap), rowGap: pixels(css.rowGap) });
  // The snapshot's own tracks and step: tracks it refuses leave no columns, and a step it cannot use is Infinity.
  if (!grid.cols.length || !isFiniteNumber(grid.pitch) || grid.pitch <= 0) return null;
  return {
    grid,
    point(/** @type {Point} */ ev) {
      const { left, top } = canvas.getBoundingClientRect();
      return { x: ev.clientX - left - borderX - insetX, y: ev.clientY - top - borderY - insetY,
        shift: ev.shiftKey, alt: ev.altKey };
    },
    offset(/** @type {HTMLElement} */ block, /** @type {Box} */ home) {
      const origin = canvas.getBoundingClientRect(), rect = block.getBoundingClientRect();
      return { x: rect.left - origin.left - borderX - home.x, y: rect.top - origin.top - borderY - home.y,
        width: rect.width - home.width, height: rect.height - home.height };
    },
    steps: (/** @type {{ x0: number, y0: number, orig: readonly number[] }} */ state, /** @type {At} */ point) =>
      steps(grid, state, point),
  };
}

/** Where the pointer would be if every row were as low as the lowest one, which is how the snap rule counts rows
 * (../geometry/snap.js). A row with a picture is drawn many times taller: carried past half of it, a block has come one
 * row further, and not as many as its height holds.
 * @param {import('../geometry/snapshot.js').Snapshot} grid
 * @param {{ x0: number, y0: number, orig: readonly number[] }} state @param {At} point @returns {At} */
function steps({ rows, rg, pitch }, { x0, y0, orig }, point) {
  const dx = point.x - x0, dy = point.y - y0, axis = dragAxis(dx, dy, point.shift), from = orig[0] - 1;
  if (axis === 'rows') return { ...point, y: y0 };
  const step = (/** @type {number} */ i) => i < rows.length ? rows[i] + rg : pitch;
  // The top edge of what is carried, from the grid's top, and then the row it stands in.
  let y = dy, row = 0;
  for (let i = 0; i < from; i += 1) y += step(i);
  while (row < rows.length && y >= step(row)) y -= step(row++);
  return { ...point, x: axis === 'cols' ? x0 : point.x, y: y0 + (row - from) * pitch + y * (pitch / step(row)) };
}
