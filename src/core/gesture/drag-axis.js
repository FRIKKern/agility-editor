// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/drag-axis.js
// Ours, not read on the oracle: Shift pressed during a block drag keeps the move on one axis. The axis is the one
// the pointer has moved most along since the press: mostly sideways keeps the rows ('rows'), mostly up and down keeps
// the columns ('cols'). Without Shift, or before any move, nothing is locked (null).
/** @param {number} dx @param {number} dy @param {boolean} shift @returns {'rows' | 'cols' | null} */
export function dragAxis(dx, dy, shift) {
  if (!shift || (!dx && !dy)) return null;
  return Math.abs(dx) >= Math.abs(dy) ? 'rows' : 'cols';
}
