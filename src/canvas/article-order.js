// The notice reports the drawn order. A separate order stays separate even while the two views agree.
import { canvasRows, frameAt, wideFlow } from './frames.js';

/** @import { Section, Area } from '../model/types.js' */
/** @typedef {[string, Area]} Slot */
/** @import { PlaceOp, CompactOrderOp } from '../ops/place.js' */
/** @typedef {PlaceOp | CompactOrderOp} OrderOp */

// Row ends are exclusive. A shared row belongs to a composition even if both layers are the same.
// Keep side-by-side grids on the grid controls. In an overlay, a vertical article move can still
// change reading order without moving the picture or the text on top of it.
/** @param {Slot[]} slots */
function composition(slots) {
  let kind = 'stack';
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i][1];
    for (let j = i + 1; j < slots.length; j++) {
      const b = slots[j][1];
      if (b[0] >= a[2]) break;
      if (b[1] >= a[3] || a[1] >= b[3]) return 'grid';
      kind = 'overlay';
    }
  }
  return kind;
}

/** Same fallback boxes and row/column ordering as drawnBlocks. A tie keeps document order.
 * @param {Section} section */
export function compactStack(section, includeDerived = false) {
  const compact = frameAt(section, 'compact');
  if (!compact || (!compact.places && !includeDerived)) return null;
  const { rows } = canvasRows(section, 'compact', compact.cols);
  /** @type {Slot[]} */
  const slots = section.blocks.map(({ id }, i) => [id, rows[i].area]);
  slots.sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1]);
  const different = slots.some(([id], i) => id !== section.blocks[i].id);
  const kind = composition(slots);
  // Fallback rows draw after the last saved box. Include them in the notice, but compare only
  // the saved subsequences when deciding whether someone composed a different Compact order.
  const places = compact.places;
  const saved = id => places && Object.hasOwn(places, id);
  const boxes = slots.filter(([id]) => saved(id));
  const handOrdered = kind === 'stack' && different && section.blocks.filter(b => saved(b.id))
    .some(({ id }, i) => boxes[i][0] !== id);
  const order = places && (handOrdered || section.layout.compactOrder === 'separate') ? 'separate' : 'article';
  const follows = order === 'article' && kind === 'stack';
  return { slots, different, kind, order, follows };
}

/** A layout's blocks from the top down, then from the left. Blocks in one spot always come in the same order.
 * @param {Section} section @param {string} name */
export function drawnOrder(section, name) {
  const { rows } = canvasRows(section, name, frameAt(section, name)?.cols);
  return section.blocks.map(({ id }, i) => ({ id, area: rows[i].area }))
    .sort((a, b) => a.area[0] - b.area[0] || a.area[1] - b.area[1] || (a.id < b.id ? -1 : 1))
    .map(({ id }) => id).join('\0');
}

/** Whether an article's wide page is read as it is drawn, with columns or without: no block is read before one that
 * stands above it. @param {Section} section */
function readsDown({ blocks, layout }) {
  const wide = layout.frames.wide, places = wide?.places;
  if (layout.article !== true || !wide?.ref || !places || layout.relations?.length) return false;
  /** The lowest top so far, by column. @type {number[]} */ const tops = [];
  return blocks.every(({ id }) => {
    const area = Object.hasOwn(places, id) && places[id].area;
    if (!area) return false;
    const [top, left, , right] = area;
    for (let col = left; col < right; col++) {
      if (top < (tops[col] ?? 0)) return false;
      tops[col] = top;
    }
    return true;
  });
}

/** The phone page's order beside the one the page is read in. Null where the wide page isn't read as it is drawn: then
 * there is no order of it to follow.
 * @param {Section} section */
export function compactOrder(section) {
  return wideFlow(section) || readsDown(section) ? compactStack(section) : null;
}

/** The reference may move while a separate Compact composition stays in place.
 * @param {Section} section @param {string} [frameName] @param {string | string[]} [moving] */
export function articleFlow(section, frameName = 'wide', moving = '') {
  if (!wideFlow(section, moving)) return false;
  if (frameName !== 'compact') return frameName === 'wide';
  const compact = compactStack(section);
  return !compact || compact.kind === 'overlay' || (compact.kind === 'stack' && compact.order === 'article');
}

/** Reserve the extra rows at resize time, while the stack is still unambiguous. Closing a negative
 * gap during a later reorder would lose the original geometry and push a different pair together.
 * Shift the tail by one common offset so all its gaps, columns, heights and image choices survive.
 * @param {Section} section @param {PlaceOp[]} ops @returns {PlaceOp[] | null} */
export function growCompact(section, ops) {
  const op = ops[0];
  if (op?.frame !== 'compact' || !op.area) return null;
  const places = section.layout.frames.compact?.places ?? op.derived;
  if (!places || !Object.hasOwn(places, op.id)) return null;
  const old = places[op.id]?.area;
  if (!old || old[0] !== op.area[0] || old[2] >= op.area[2] || !wideFlow(section)) return null;
  const compact = compactStack(section, true);
  if (!compact?.follows) return null;
  // Held resize keys already included the translated rows in their preview.
  if (ops.length > 1) return ops;
  const next = compact.slots.findIndex(([id]) => id === op.id) + 1;
  if (!next || next === compact.slots.length) return ops;
  const shift = op.area[2] - compact.slots[next][1][0];
  if (shift <= 0) return ops;
  const planned = [op];
  for (const [id, [top, left, bottom, right]] of compact.slots.slice(next)) {
    if (!Object.hasOwn(places, id)) break; // Unplaced rows follow the last saved row automatically.
    planned.push({ op: 'place', frame: 'compact', id, area: [top + shift, left, bottom + shift, right] });
  }
  return planned;
}

/** Reuse each slot's leading gap and each block's own height and columns within the supplied range.
 * Only explicit Follow supplies the whole of a separate composition. Keep focal points and layers.
 * @param {Section} section @param {string} frame @param {Slot[]} slots @param {string[]} order
 * @returns {PlaceOp[]} */
export function stack(section, frame, slots, order) {
  const areas = new Map(slots);
  const places = section.layout.frames[frame].places;
  /** @type {PlaceOp[]} */ const ops = [];
  // Trailing unplaced blocks already draw after the last saved row, in the new document order.
  let last = order.length - 1;
  while (last >= 0 && !Object.hasOwn(places, order[last])) last--;
  if (last < 0) return ops;
  let row = slots[0][1][0], edge = row;
  for (let i = 0; i <= last; i++) {
    const id = order[i];
    const [start, , end] = slots[i][1];
    row += Math.max(0, start - edge);
    edge = Math.max(edge, end);
    const [top, left, bottom, right] = areas.get(id);
    const next = row + (bottom - top);
    if (row !== top || !Object.hasOwn(places, id))
      ops.push({ op: 'place', frame, id, area: [row, left, next, right] });
    row = next;
  }
  return ops;
}

/** Only the explicit button, Follow the wide page, may restack a different Compact composition. The document stays put.
 * @param {Section} section @returns {OrderOp[]} */
export function followArticle(section) {
  const compact = compactOrder(section);
  if (!compact?.different) return [];
  const ops = stack(section, 'compact', compact.slots, section.blocks.map(b => b.id));
  if (section.layout.compactOrder === 'article') return ops;
  return [...ops, { op: 'set-compact-order', section: section.id, order: 'article' }];
}

/** The places for `order`, which differs from the document only from `from` to `to`.
 * In an ordered stack the sum of the crossed heights and gaps is invariant. The last bottom
 * therefore stays fixed in either direction. Never unpack an overlay as part of this operation.
 * @param {Section} section @param {string[]} order @param {number} from @param {number} to
 * @returns {OrderOp[]} */
export function articlePlaces(section, order, from, to) {
  const first = Math.min(from, to), end = Math.max(from, to) + 1;
  const moved = order.slice(first, end);
  const { places } = section.layout.frames.wide;
  const wide = section.blocks.slice(first, end);
  const ops = stack(section, 'wide', wide.map(({ id }) => [id, places[id].area]), moved);
  const compact = compactStack(section);
  // A manual stack can predate the order setting or come from a direct placement. Remember its
  // intent in the same undo step as the move, before a matching document order can hide it.
  if (compact?.order === 'separate' && section.layout.compactOrder !== 'separate')
    return [...ops, { op: 'set-compact-order', section: section.id, order: 'separate' }];
  // Project the crossed range onto the saved Compact boxes. A fallback row has no slot to
  // exchange and never acquires one here. Keep each saved slot's gap even across a missing row.
  if (compact?.follows) {
    const saved = moved.filter(id => Object.hasOwn(section.layout.frames.compact.places, id));
    if (saved.length > 1) {
      const crossed = new Set(saved);
      const slots = compact.slots.filter(([id]) => crossed.has(id));
      ops.push(...stack(section, 'compact', slots, saved));
    }
  }
  return ops;
}
