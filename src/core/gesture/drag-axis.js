// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/drag-axis.js
// Ours, not read on the oracle: Shift pressed during a block drag keeps the move on one axis. The axis is the one
// the pointer has moved most along since the press: mostly sideways keeps the rows ('rows'), mostly up and down keeps
// the columns ('cols'). Without Shift, or before any move, nothing is locked (null).
// A distance that is not a number locks nothing, so no valueOf runs and a symbol never throws, and Math.abs is taken
// at load, so a page that replaces it later cannot steer the lock.
const abs = Math.abs;

/** @param {number} dx @param {number} dy @param {boolean} shift @returns {'rows' | 'cols' | null} */
export function dragAxis(dx, dy, shift) {
  if (!shift || typeof dx !== 'number' || typeof dy !== 'number' || (!dx && !dy)) return null;
  return abs(dx) >= abs(dy) ? 'rows' : 'cols';
}
