// The grid-line solver behind planRelationRepair (relations.js): lower bounds on grid lines, a search for the fewest
// boxes to free, and a pass that keeps original lines. It works on our own boxes and numbers only, on built-ins
// taken at load: no spread, iterator, generator or live Array, Set or Map member, and every list grows by
// definition, so an index setter planted on Array.prototype never runs and a replaced Symbol.iterator decides nothing.
import { put } from './relations-read.js';

const apply = Reflect.apply, sort = Array.prototype.sort, construct = Reflect.construct, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has, hasOwn = Object.hasOwn;
const BIG = Number.MAX_SAFE_INTEGER;

/** @typedef {{ __proto__?: null, id: string, area: number[] }} Box */
/** @typedef {{ __proto__?: null, rel: unknown, edge: unknown, block: unknown, blocks: unknown[] | null }} Relation */
/** @typedef {{ __proto__?: null, from: number, to: number, gap: number, keep: number }} Bound */
/** @typedef {{ __proto__?: null, lines: number[] | null, conflict: number[] }} Solution */
/** @typedef {{ __proto__?: null, changed: number[], bounds: Bound[], lines: number[] }} Plan */

/** Each edge's place in an area, with no prototype: a caller's edge name never reaches Object.prototype. */
export const EDGE = /** @type {Record<string, number>} */ (/** @type {unknown} */ (
  { __proto__: null, top: 0, bottom: 2, left: 1, right: 3 }));
export const EDGE_NAMES = /** @type {const} */ (['top', 'bottom', 'left', 'right']);

/** @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);
/** @param {number} box @param {number} edge */
export const line = (box, edge) => 1 + box * 4 + edge;
/** @param {number} from @param {number} to @param {number} gap @param {number} [keep] @returns {Bound} */
const bound = (from, to, gap, keep = -1) => ({ __proto__: null, from, to, gap, keep });

/** A new list of `a`'s items, then `b`'s. @template T @param {T[]} a @param {T[]} b */
export function joined(a, b) {
  /** @type {T[]} */ const out = [];
  for (let i = 0; i < a.length; i++) append(out, a[i]);
  for (let i = 0; i < b.length; i++) append(out, b[i]);
  return out;
}

/** The list sorted by `compare`, in place, by the saved sort. @template T @param {T[]} list
 * @param {(a: T, b: T) => number} compare */
export const sorted = (list, compare) => apply(sort, list, [compare]);

/** Whether the list holds `value`. @param {unknown[]} list @param {unknown} value */
export function holds(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** Bounds that make line `b` sit `delta` after line `a`. @param {number} a @param {number} b @param {number} delta
 * @param {number} [keep] @returns {Bound[]} */
function equal(a, b, delta, keep = -1) {
  /** @type {Bound[]} */ const out = [];
  append(out, bound(a, b, delta, keep));
  append(out, bound(b, a, -delta, keep));
  return out;
}

/** @template T @param {number} size @param {T} value @returns {T[]} */
function filled(size, value) {
  /** @type {T[]} */ const out = [];
  for (let i = 0; i < size; i++) append(out, value);
  return out;
}

/** The fixed boxes on the bound chain that ends at `end`. @param {(Bound | null)[]} previous @param {number} end
 * @returns {Solution} */
function conflictAt(previous, end) {
  const seen = filled(previous.length, false);
  /** @type {number[]} */ const conflict = [];
  while (previous[end] !== null && !seen[end]) {
    seen[end] = true;
    const b = previous[end];
    if (b.keep >= 0 && !holds(conflict, b.keep)) append(conflict, b.keep);
    end = b.from;
  }
  return { __proto__: null, lines: null, conflict };
}

/** Lower bounds `to >= from + gap`, node 0 fixed at grid line zero; a positive cycle names its fixed boxes.
 * @param {number} size @param {Bound[]} bounds @returns {Solution} */
function relax(size, bounds) {
  const lines = filled(size, 0);
  /** @type {(Bound | null)[]} */ const previous = filled(size, null);
  let changed = -1;
  for (let step = 0; step < size; step++) {
    changed = -1;
    for (let i = 0; i < bounds.length; i++) {
      const b = bounds[i], next = lines[b.from] + b.gap;
      if (next <= lines[b.to]) continue;
      lines[b.to] = next;
      previous[b.to] = b;
      if (b.to === 0) return conflictAt(previous, 0);
      changed = b.to;
    }
    if (changed < 0) return { __proto__: null, lines, conflict: [] };
  }
  return conflictAt(previous, changed);
}

/** Row bounds keep the top-to-bottom order; two starts on one row keep left-to-right order, by separating the rows
 * or ordering the columns. @param {number} size @param {Bound[]} bounds @param {number[]} visual
 * @returns {Solution} */
function solve(size, bounds, visual) {
  const answer = relax(size, bounds), lines = answer.lines;
  if (lines === null) return answer;
  for (let i = 1; i < visual.length; i++) {
    const a = visual[i - 1], b = visual[i];
    const gap = a < b ? 0 : 1; // Equal starts use block order.
    if (lines[a] !== lines[b] || lines[a + 1] + gap <= lines[b + 1]) continue;
    const columns = solve(size, joined(bounds, [bound(a + 1, b + 1, gap)]), visual);
    if (columns.lines !== null) return columns;
    const rows = solve(size, joined(bounds, [bound(a, b, 1)]), visual);
    if (rows.lines !== null) return rows;
    const conflict = joined(columns.conflict, []);
    for (let j = 0; j < rows.conflict.length; j++) {
      if (!holds(conflict, rows.conflict[j])) append(conflict, rows.conflict[j]);
    }
    return { __proto__: null, lines: null, conflict };
  }
  return answer;
}

/** The bounds of the boxes and the declared relations, or null for a relation this cannot keep.
 * @param {Box[]} boxes @param {number} last @param {Relation[]} relations @param {number[]} visual */
export function layoutBounds(boxes, last, relations, visual) {
  const index = /** @type {Map<unknown, number>} */ (construct(SavedMap, []));
  for (let i = 0; i < boxes.length; i++) apply(mapSet, index, [boxes[i].id, i]);
  const known = (/** @type {unknown} */ id) => apply(mapHas, index, [id]);
  /** @type {Bound[]} */ const bounds = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = line(i, 0);
    append(bounds, bound(0, a, 1));
    append(bounds, bound(0, a + 1, 1));
    append(bounds, bound(a, a + 2, 1));
    append(bounds, bound(a + 1, a + 3, 1));
    append(bounds, bound(a + 2, 0, -BIG));
    append(bounds, bound(a + 3, 0, -last));
  }
  for (let i = 1; i < visual.length; i++) append(bounds, bound(visual[i - 1], visual[i], 0));
  for (let k = 0; k < relations.length; k++) {
    const r = relations[k], blocks = r.blocks;
    if (r.rel === 'lead' && known(r.block)) {
      const lead = line(apply(mapGet, index, [r.block]), 0);
      for (let i = 0; i < visual.length; i++) append(bounds, bound(lead, visual[i], 0));
      continue;
    }
    if (r.rel !== 'align' || typeof r.edge !== 'string' || !apply(hasOwn, undefined, [EDGE, r.edge])
      || blocks === null || blocks.length < 2) return null;
    /** @type {number[]} */ const lines = [];
    for (let i = 0; i < blocks.length; i++) {
      if (!known(blocks[i])) return null;
      append(lines, line(apply(mapGet, index, [blocks[i]]), EDGE[r.edge]));
    }
    sorted(lines, (a, b) => a - b);
    for (let i = 1; i < lines.length; i++) {
      const pair = equal(lines[0], lines[i], 0);
      append(bounds, pair[0]);
      append(bounds, pair[1]);
    }
  }
  return sorted(bounds, (a, b) => a.from - b.from || a.to - b.to || a.gap - b.gap);
}

/** A smallest set of boxes to free: each conflict forces a change among its fixed boxes, and disjoint known
 * conflicts bound how many more changes a set needs. @param {Box[]} boxes @param {Bound[]} bounds
 * @param {number[]} visual @returns {Plan | null} */
export function fewestChanges(boxes, bounds, visual) {
  const size = 4 * boxes.length + 1;
  /** @type {Bound[][]} */ const fixed = [];
  for (let i = 0; i < boxes.length; i++) {
    /** @type {Bound[]} */ let kept = [];
    for (let edge = 0; edge < 4; edge++) kept = joined(kept, equal(0, line(i, edge), boxes[i].area[edge], i));
    append(fixed, kept);
  }
  /** @type {Record<string, true>} */ const visited = { __proto__: null };
  /** @type {number[][]} */ const conflicts = [];
  /** @type {Plan | null} */ let best = null;

  /** @param {number[]} changed */
  function search(changed) {
    if (best !== null && changed.length >= best.changed.length) return;
    const ids = sorted(joined(changed, []), (a, b) => a - b);
    let key = 'k';
    for (let i = 0; i < ids.length; i++) key += `${ids[i]},`;
    if (visited[key] === true) return;
    visited[key] = true;
    const used = joined(changed, []);
    let minimum = changed.length;
    for (let c = 0; c < conflicts.length; c++) {
      const conflict = conflicts[c];
      let overlaps = false;
      for (let i = 0; i < conflict.length; i++) if (holds(used, conflict[i])) overlaps = true;
      if (overlaps) continue;
      for (let i = 0; i < conflict.length; i++) append(used, conflict[i]);
      minimum += 1;
      if (best !== null && minimum >= best.changed.length) return;
    }
    let attempt = bounds;
    for (let i = 0; i < fixed.length; i++) if (!holds(changed, i)) attempt = joined(attempt, fixed[i]);
    const result = solve(size, attempt, visual);
    if (result.lines !== null) {
      best = { __proto__: null, changed, bounds: attempt, lines: result.lines };
      return;
    }
    if (result.conflict.length) append(conflicts, result.conflict);
    const next = sorted(joined(result.conflict, []), (a, b) => b - a);
    for (let i = 0; i < next.length; i++) {
      if (!holds(changed, next[i])) search(joined(changed, [next[i]]));
    }
  }

  search([]);
  return best;
}

/** After the fewest changes, keep original spans and grid lines wherever the bounds allow. @param {Box[]} boxes
 * @param {number[]} visual @param {Plan} plan @returns {number[]} */
export function preferOriginal(boxes, visual, plan) {
  let bounds = plan.bounds, lines = plan.lines;
  /** @param {Bound[]} preferred */
  function prefer(preferred) {
    const attempt = joined(bounds, preferred), result = solve(lines.length, attempt, visual);
    if (result.lines === null) return;
    bounds = attempt;
    lines = result.lines;
  }
  const ids = sorted(joined(plan.changed, []), (a, b) => a - b);
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k], a = line(i, 0), area = boxes[i].area;
    prefer(equal(a, a + 2, area[2] - area[0]));
    prefer(equal(a + 1, a + 3, area[3] - area[1]));
  }
  for (let k = 0; k < ids.length; k++) {
    for (let edge = 0; edge < 4; edge++) prefer(equal(0, line(ids[k], edge), boxes[ids[k]].area[edge]));
  }
  return lines;
}
