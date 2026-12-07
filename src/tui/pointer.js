import { dropOp } from '../core/gesture/drop.js';
import { startMove, updateMove } from '../core/gesture/move.js';
import { startResize, updateResize } from '../core/gesture/resize.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {ReturnType<typeof import('./project.js').projectFrame>} Projection */
/** @typedef {ReturnType<typeof import('./project.js').resolveFrame>} Resolved */
/** @typedef {ReturnType<typeof import('./project.js').hitTest>} Hit */
/** @typedef {import('tui').Mouse & { shift?: boolean, alt?: boolean }} Pointer */

/**
 * Pointer positions invert the same scale used by projection. Capture that scale and origin at press time.
 * @param {Section} section @param {Resolved} resolved @param {Projection} grid @param {Hit} hit
 * @param {Pointer} press @param {{ x: number, y: number, scroll: number }} viewport
 */
export function startPointer(section, resolved, grid, hit, press, viewport) {
  const { box, dir } = hit;
  const opts = resolved.pinned ? {} : { derived: resolved.places };
  const point = (/** @type {Pointer} */ mouse) => ({
    x: (mouse.x - viewport.x + 0.5) / grid.scale,
    y: ((mouse.y - viewport.y + viewport.scroll) * 2 + 1) / grid.scale,
    shift: mouse.shift,
    alt: mouse.alt,
  });
  const args = /** @type {const} */ ([section, resolved.name, box.block.id]);
  const size = dir ? startResize(...args, dir, point(press), grid.measure, opts) : null;
  const move = size ? null : startMove(...args, point(press), grid.measure, opts);
  let target = size ?? move;
  return {
    get preview() { return { id: target.id, area: target.target }; },
    get label() { return size ? 'Resized element' : 'Moved element'; },
    update(/** @type {Pointer} */ mouse) {
      if (press.x === mouse.x && press.y === mouse.y) target = size ?? move;
      else target = size ? updateResize(size, point(mouse)) : updateMove(move, point(mouse));
    },
    finish() { return dropOp(target); },
  };
}
