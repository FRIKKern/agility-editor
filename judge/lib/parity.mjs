const MIN_WIDTHS = 5;
const MAX_DRIFT_PX = 1;
const DIMENSIONS = ['x', 'y', 'w', 'h'];

function indexBoxes(boxes) {
  if (!Array.isArray(boxes) || !boxes.length) return null;
  const byBlock = new Map();
  for (const box of boxes) {
    if (typeof box?.block !== 'string' || !box.block || byBlock.has(box.block)) return null;
    if (!DIMENSIONS.every((key) => Number.isFinite(box[key])) || box.w < 0 || box.h < 0) return null;
    byBlock.set(box.block, box);
  }
  return byBlock;
}

function maxDrift(canvasBoxes, liveBoxes) {
  const canvas = indexBoxes(canvasBoxes);
  const live = indexBoxes(liveBoxes);
  if (!canvas || !live || canvas.size !== live.size) return null;
  let max = 0;
  for (const [block, box] of canvas) {
    const other = live.get(block);
    if (!other) return null;
    for (const key of DIMENSIONS) max = Math.max(max, Math.abs(box[key] - other[key]));
  }
  return Number.isFinite(max) ? max : null;
}

// Each surface uses the measurement snapshot's frame -> width -> { boxes } shape.
// A diff needs a complete pair, so an unmeasurable pair fails without a changed_px row.
export function verifyParity(canvasFrames, liveFrames) {
  const canvas = new Map(Object.entries(canvasFrames ?? {}));
  const live = new Map(Object.entries(liveFrames ?? {}));
  const widths = new Set();
  const diffs = [];
  let complete = true;
  for (const frame of new Set([...live.keys(), ...canvas.keys()])) {
    const canvasWidths = new Map(Object.entries(canvas.get(frame) ?? {}));
    const liveWidths = new Map(Object.entries(live.get(frame) ?? {}));
    const keys = new Set([...liveWidths.keys(), ...canvasWidths.keys()]);
    if (!keys.size) complete = false;
    for (const key of keys) {
      const width = Number(key);
      if (!Number.isSafeInteger(width) || width < 1 || String(width) !== key) {
        complete = false;
        continue;
      }
      const changed_px = maxDrift(canvasWidths.get(key)?.boxes, liveWidths.get(key)?.boxes);
      if (changed_px === null) {
        complete = false;
        continue;
      }
      widths.add(width);
      diffs.push({ frame, width, changed_px });
    }
  }
  complete = complete && widths.size >= MIN_WIDTHS;
  const status = complete && diffs.every((diff) => diff.changed_px <= MAX_DRIFT_PX) ? 'pass' : 'fail';
  return { complete, status, diffs };
}
