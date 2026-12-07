// Explicit candidates for seam 1 rule 7 and a seam 2 place batch for relations the author has declared.
import { readingOrder } from '../model/place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Relation} Relation */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */
/** @typedef {{ derived?: Record<string, Place> }} Options */
/** @typedef {{ id: string, area: Area }} Box */
/** @typedef {{ from: number, to: number, gap: number, keep?: number }} Bound */
/** @typedef {{ lines: number[], conflict?: never } | { lines?: never, conflict: number[] }} Solution */

const EDGE = /** @type {const} */ ({ top: 0, bottom: 2, left: 1, right: 3 });

/**
 * @param {Section} section @param {string | Frame} frame @param {Options} options
 */
function boxesOf(section, frame, { derived }) {
  const frames = section?.layout?.frames ?? {};
  const name = typeof frame === 'string' ? frame : Object.keys(frames).find((key) => frames[key] === frame);
  const stored = typeof frame === 'string' ? (Object.hasOwn(frames, frame) ? frames[frame] : undefined) : frame;
  const last = (stored?.cols ?? 0) + 1;
  const places = stored?.places ?? derived;
  /** @type {Box[]} */
  const boxes = [];
  if (last > 1 && Number.isSafeInteger(last) && places) {
    for (const id of new Set(readingOrder(section))) {
      const a = Object.hasOwn(places, id) ? places[id]?.area : undefined;
      if (Array.isArray(a) && a.length === 4 && a.every((n) => Number.isSafeInteger(n) && n >= 1)
          && a[0] < a[2] && a[1] < a[3] && a[3] <= last) boxes.push({ id, area: a });
    }
  }
  return { name, stored, last, boxes };
}

const byPosition = (/** @type {Box} */ a, /** @type {Box} */ b) => a.area[0] - b.area[0] || a.area[1] - b.area[1];

/**
 * Offer one candidate per shared edge line and the first placed block from top to bottom, then left to right.
 * The caller can put a candidate in a `relate` op after the author accepts it.
 * @param {Section} section @param {string | Frame} frame @param {Options} [options]
 * @returns {Relation[]}
 */
export function suggestRelations(section, frame, options = {}) {
  const { boxes } = boxesOf(section, frame, options);
  const declared = section?.layout?.relations ?? [];
  /** @type {Relation[]} */
  const candidates = [];
  for (const edge of /** @type {(keyof typeof EDGE)[]} */ (Object.keys(EDGE))) {
    /** @type {Map<number, string[]>} */
    const groups = new Map();
    for (const { id, area } of boxes) {
      const key = area[EDGE[edge]];
      const group = groups.get(key) ?? [];
      group.push(id);
      groups.set(key, group);
    }
    for (const blocks of groups.values()) {
      if (blocks.length < 2) continue;
      if (declared.some((r) => r.rel === 'align' && r.edge === edge && blocks.every((id) => r.blocks?.includes(id))))
        continue;
      candidates.push({ rel: 'align', edge, blocks });
    }
  }
  const first = boxes.toSorted(byPosition)[0];
  if (first && !declared.some((r) => r.rel === 'lead')) candidates.push({ rel: 'lead', block: first.id });
  return candidates;
}

const line = (/** @type {number} */ box, /** @type {number} */ edge) => 1 + box * 4 + edge;
const bound = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ gap) => ({ from, to, gap });
const equal = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ delta = 0) =>
  [bound(a, b, delta), bound(b, a, -delta)];

/** @param {Bound[]} previous @param {number} end @returns {Solution} */
function conflictAt(previous, end) {
  const seen = new Set(), conflict = new Set();
  while (previous[end] && !seen.has(end)) {
    seen.add(end);
    const b = previous[end];
    if (b.keep !== undefined) conflict.add(b.keep);
    end = b.from;
  }
  return { conflict: [...conflict] };
}

/**
 * Solve lower bounds of the form to >= from + gap, with node 0 fixed at grid line zero.
 * A positive cycle is impossible. The fixed boxes on that cycle explain which original places conflict.
 * @param {number} size @param {Bound[]} bounds @returns {Solution}
 */
function relax(size, bounds) {
  const lines = Array(size).fill(0);
  /** @type {Bound[]} */
  const previous = [];
  let changed;
  for (let step = 0; step < size; step++) {
    changed = undefined;
    for (const b of bounds) {
      const next = lines[b.from] + b.gap;
      if (next <= lines[b.to]) continue;
      lines[b.to] = next;
      previous[b.to] = b;
      if (b.to === 0) return conflictAt(previous, 0);
      changed = b.to;
    }
    if (changed === undefined) return { lines };
  }
  return conflictAt(previous, changed);
}

/**
 * Row bounds preserve the previous top-to-bottom order. For two starts on the same row, enforce left-to-right order.
 * A reversed pair can be repaired by separating the rows or ordering the columns.
 * @param {number} size @param {Bound[]} bounds @param {number[]} visual @returns {Solution}
 */
function solve(size, bounds, visual) {
  const answer = relax(size, bounds);
  if (!answer.lines) return answer;
  const { lines } = answer;
  for (let i = 1; i < visual.length; i++) {
    const a = visual[i - 1], b = visual[i];
    const gap = a < b ? 0 : 1; // Equal starts use block order.
    if (lines[a] !== lines[b] || lines[a + 1] + gap <= lines[b + 1]) continue;
    const columns = solve(size, [...bounds, bound(a + 1, b + 1, gap)], visual);
    if (columns.lines) return columns;
    const rows = solve(size, [...bounds, bound(a, b, 1)], visual);
    if (rows.lines) return rows;
    return { conflict: [...new Set([...columns.conflict, ...rows.conflict])] };
  }
  return answer;
}

/** @param {Box[]} boxes @param {number} last @param {Relation[]} relations @param {number[]} visual */
function layoutBounds(boxes, last, relations, visual) {
  const index = new Map(boxes.map(({ id }, i) => [id, i]));
  const bounds = boxes.flatMap((_, i) => {
    const a = line(i, 0);
    return [bound(0, a, 1), bound(0, a + 1, 1), bound(a, a + 2, 1), bound(a + 1, a + 3, 1),
      bound(a + 2, 0, -Number.MAX_SAFE_INTEGER), bound(a + 3, 0, -last)];
  });
  for (let i = 1; i < visual.length; i++) bounds.push(bound(visual[i - 1], visual[i], 0));
  for (const r of relations) {
    if (r?.rel === 'lead' && index.has(r.block)) {
      const lead = line(index.get(r.block), 0);
      for (const top of visual) bounds.push(bound(lead, top, 0));
    } else if (r?.rel === 'align' && Object.hasOwn(EDGE, r.edge) && r.blocks?.length >= 2
        && r.blocks.every((id) => index.has(id))) {
      const edge = EDGE[r.edge];
      const [first, ...rest] = r.blocks.map((id) => line(index.get(id), edge)).sort((a, b) => a - b);
      for (const n of rest) bounds.push(...equal(first, n));
    } else {
      return null;
    }
  }
  return bounds.sort((a, b) => a.from - b.from || a.to - b.to || a.gap - b.gap);
}

/**
 * Find a smallest set of boxes to free. Each conflict forces at least one change among its fixed boxes.
 * Disjoint known conflicts give a lower bound on the number of additional changes.
 * @param {Box[]} boxes @param {Bound[]} bounds @param {number[]} visual
 */
function fewestChanges(boxes, bounds, visual) {
  const size = 4 * boxes.length + 1;
  const fixed = boxes.map(({ area }, i) => area.flatMap((value, edge) =>
    equal(0, line(i, edge), value).map((b) => ({ ...b, keep: i }))));
  const visited = new Set();
  /** @type {number[][]} */
  const conflicts = [];
  /** @type {{ changed: Set<number>, bounds: Bound[], lines: number[] } | undefined} */
  let best;

  /** @param {Set<number>} changed */
  function search(changed) {
    if (best && changed.size >= best.changed.size) return;
    const key = [...changed].sort((a, b) => a - b).join(',');
    if (visited.has(key)) return;
    visited.add(key);

    const used = new Set(changed);
    let minimum = changed.size;
    for (const conflict of conflicts) {
      if (conflict.some((i) => used.has(i))) continue;
      for (const i of conflict) used.add(i);
      if (++minimum >= best?.changed.size) return;
    }

    const attempt = bounds.concat(fixed.flatMap((b, i) => changed.has(i) ? [] : b));
    const result = solve(size, attempt, visual);
    if (result.lines) {
      best = { changed, bounds: attempt, lines: result.lines };
      return;
    }
    if (result.conflict.length) conflicts.push(result.conflict);
    for (const i of result.conflict.toSorted((a, b) => b - a)) search(new Set([...changed, i]));
  }

  search(new Set());
  return best;
}

/**
 * After minimizing the number of ops, keep original spans and grid lines wherever the constraints permit.
 * @param {Box[]} boxes @param {number[]} visual
 * @param {{ changed: Set<number>, bounds: Bound[], lines: number[] }} plan
 */
function preferOriginal(boxes, visual, { changed, bounds, lines }) {
  /** @param {Bound[]} preferred */
  function prefer(preferred) {
    const attempt = [...bounds, ...preferred];
    const result = solve(lines.length, attempt, visual);
    if (result.lines) {
      bounds = attempt;
      lines = result.lines;
    }
  }

  const ids = [...changed].sort((a, b) => a - b);
  for (const i of ids) {
    const a = line(i, 0), area = boxes[i].area;
    prefer(equal(a, a + 2, area[2] - area[0]));
    prefer(equal(a + 1, a + 3, area[3] - area[1]));
  }
  for (const i of ids) boxes[i].area.forEach((value, edge) => prefer(equal(0, line(i, edge), value)));
  return lines;
}

/**
 * Plan one undoable batch with the fewest changed places. A lead starts on the earliest row, which it may share.
 * Keep block order and the relative order of visual starts. Rows start at 1, columns stay within 1..cols+1.
 * Pass the resolved boxes as `derived` for an unpinned frame. An unavailable or impossible repair returns [].
 * A relation target needs a grid place in the pinned or resolved boxes. An implicit stack has no editable place.
 * @param {Section} section @param {string | Frame} frame @param {Options} [options]
 * @returns {PlaceOp[]}
 */
export function planRelationRepair(section, frame, options = {}) {
  const relations = section?.layout?.relations ?? [];
  if (!relations.length) return [];
  const { name, stored, boxes, last } = boxesOf(section, frame, options);
  if (!name || !boxes.length) return [];
  const index = new Map(boxes.map((box, i) => [box, i]));
  const visual = boxes.toSorted(byPosition).map((box) => line(index.get(box), 0));
  const bounds = layoutBounds(boxes, last, relations, visual);
  const plan = bounds && fewestChanges(boxes, bounds, visual);
  if (!plan?.changed.size) return [];
  const lines = preferOriginal(boxes, visual, plan);
  /** @type {PlaceOp[]} */
  const ops = [];
  for (const [i, box] of boxes.entries()) {
    if (!plan.changed.has(i)) continue;
    const start = line(i, 0);
    ops.push({ op: 'place', section: section.id, frame: name, id: box.id, area: lines.slice(start, start + 4) });
  }
  if (!stored.places) ops[0].derived = structuredClone(options.derived);
  return ops;
}
