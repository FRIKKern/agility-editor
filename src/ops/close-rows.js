// What a move or resize does to the rows it leaves empty: they close, as when a block is removed (remove-block.js).
import { applyOps } from './place.js';
import { closeEmptyRows } from './remove-block.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */

const meets = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * Plans the final places for a move or resize in one frame. Close rows after every member lands so the
 * preview can use the original grid. The resulting place ops share one revision and one undo step.
 * The rows stay open while closing them would carry a block the gesture moved back up as it sits on another block:
 * Alt+Down on the top block then lands it a row down, over the block below and said so, not back in row 1 with that
 * block slid up under it. Once the block lands clear, the rows it left close as before.
 * They also stay open while closing them would carry a moved block that passes no other block, and blocks the gesture
 * left alone with it: Alt+Down on a block with another below it in other columns moved that block up, not the chosen
 * one down. Once the moved block is wholly below a block it was not below before, the rows close as before. A block
 * the close carries alone (Alt+Down on the bottom block) goes back, and nothing moves.
 * @param {Section} base @param {PlaceOp[]} ops
 * @returns {{ ops: PlaceOp[], section: Section }} the steps, and the page once they are made
 */
export function closeGesture(base, ops) {
  const { frame } = ops[0];
  const before = /** @type {Record<string, import('../model/types.js').Place>} */ (base.layout.frames[frame]?.places
    ?? ops[0].derived ?? {});
  const { section } = applyOps(base, ops);
  const { places } = section.layout.frames[frame];
  const moved = closeEmptyRows(places), own = new Set(ops.map(({ id }) => id));
  const sits = (/** @type {string} */ id) => Object.entries(places)
    .some(([other, { area }]) => !own.has(other) && meets(places[id].area, area));
  const top = (/** @type {string} */ id) => before[id]?.area?.[0] ?? Infinity;
  const passes = (/** @type {string} */ id) => Object.entries(before)
    .some(([other, { area }]) => !own.has(other) && top(id) < area[2] && area[2] <= moved[id][0]);
  const slides = (/** @type {string} */ id) => !passes(id) && Object.keys(moved).some((other) => !own.has(other));
  if ([...own].some((id) => Object.hasOwn(moved, id) && (sits(id) || slides(id)))) {
    for (const [id, area] of Object.entries(moved)) places[id].area = area;
    return { ops, section };
  }
  const planned = ops.map((op) => {
    if (!Object.hasOwn(moved, op.id)) return op;
    delete moved[op.id];
    return { ...op, area: places[op.id].area };
  });
  for (const id of Object.keys(moved)) planned.push({ op: 'place', frame, id, area: places[id].area });
  return { ops: planned, section };
}

/** The steps alone. @param {Section} base @param {PlaceOp[]} ops */
export const closeGestureRows = (base, ops) => closeGesture(base, ops).ops;

/** `ops` without the places that are already so, as when a row closed back under a block. Their one copy of the drawn
 * places stays with the first that is left. @template {{ op: string }} T @param {Section} base @param {T[]} ops
 * @returns {T[]} */
export function onlyMoves(base, ops) {
  const first = /** @type {any} */ (ops.find((op) => 'derived' in op));
  const plain = ['op', 'section', 'frame', 'id', 'area', 'derived', 'ifRev'];
  /** @type {Map<string, unknown>} */ const at = new Map(); // Where the steps before it have left a block.
  const left = ops.filter((/** @type {any} */ op) => {
    const { frame, id, area } = op;
    if (op.op !== 'place' || !area) return true;
    const key = `${frame} ${id}`, was = at.get(key)
      ?? (base.layout.frames[frame]?.places ?? first?.derived)?.[id]?.area;
    at.set(key, area);
    return `${was}` !== `${area}` || !Object.keys(op).every((each) => plain.includes(each));
  });
  const next = first && !left.includes(first) ? left.findIndex(({ op }) => op === 'place') : -1;
  return next < 0 ? left : left.map((op, i) => i === next ? { ...op, derived: first.derived } : op);
}
