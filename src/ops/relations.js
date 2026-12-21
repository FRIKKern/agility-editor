// Explicit candidates for seam 1 rule 7 and a seam 2 place batch for relations the author has declared. The section,
// the frame and the options are read once per call as own data (relations-read.js): no getter, setter, planted
// prototype key, lying list or proxy trap decides a box or a relation, and the solver (relations-solve.js) runs on
// our own copies with built-ins taken at load. A read too large or too deep throws a RelationsReadError naming it.
import { COMPACT_COLS } from '../model/place.js';
import { copyOf, field, has, items, namesOf, put, readCall } from './relations-read.js';
import { append, EDGE, EDGE_NAMES, fewestChanges, holds, joined, layoutBounds, line, preferOriginal, sorted }
  from './relations-solve.js';

const apply = Reflect.apply, isSafe = Number.isSafeInteger, clone = structuredClone, SavedMap = Map;
const construct = Reflect.construct, mapGet = Map.prototype.get, mapSet = Map.prototype.set;

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Relation} Relation */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */
/** @typedef {import('./relations-read.js').Reads} Reads */
/** @typedef {import('./relations-solve.js').Box} Box */
/** @typedef {import('./relations-solve.js').Relation} Declared */
/** @typedef {{ derived?: Record<string, Place> }} Options */
/** @typedef {{ __proto__?: null, name: string | undefined, pinned: boolean, last: number, boxes: Box[] }} Read */

/** The block ids in block order, each once; an id that is no string places nothing. @param {Reads} reads
 * @param {unknown} section */
function readingIds(reads, section) {
  const blocks = items(reads, field(reads, section, 'blocks')) ?? [];
  /** @type {string[]} */ const ids = [];
  for (let i = 0; i < blocks.length; i++) {
    const id = field(reads, blocks[i], 'id');
    if (typeof id === 'string' && !holds(ids, id)) append(ids, id);
  }
  return ids;
}

/** The frame, its name and the boxes placed in it. A named frame is the stored one or the implied compact frame
 * (model/place.js); a frame object is named by the stored frame it is. @param {Reads} reads @param {unknown} section
 * @param {unknown} frame @param {unknown} options @returns {Read} */
function boxesOf(reads, section, frame, options) {
  const frames = field(reads, field(reads, section, 'layout'), 'frames');
  /** @type {string | undefined} */ let name;
  /** @type {unknown} */ let stored = frame;
  let implied = false;
  if (typeof frame === 'string') {
    name = frame;
    stored = field(reads, frames, frame);
    implied = frame === 'compact' && !has(reads, frames, frame) && has(reads, frames, 'wide')
      && field(reads, field(reads, frames, 'wide'), 'ref') === true;
  } else {
    reads.at = 'frame';
    const names = namesOf(reads, frames);
    for (let i = 0; name === undefined && i < names.length; i++) {
      if (field(reads, frames, names[i]) === frame) name = names[i];
    }
  }
  reads.at = 'frame';
  const cols = implied ? COMPACT_COLS : field(reads, stored, 'cols');
  const places = implied ? undefined : field(reads, stored, 'places');
  const last = (typeof cols === 'number' ? cols : 0) + 1;
  reads.at = 'options';
  const source = places ?? field(reads, options, 'derived');
  reads.at = 'section';
  /** @type {Box[]} */ const boxes = [];
  if (last > 1 && apply(isSafe, undefined, [last])) {
    const ids = readingIds(reads, section);
    for (let i = 0; i < ids.length; i++) {
      const area = items(reads, field(reads, field(reads, source, ids[i]), 'area'));
      if (area === null || area.length !== 4) continue;
      const a = /** @type {number[]} */ (area);
      let whole = true;
      for (let k = 0; k < 4; k++) if (!apply(isSafe, undefined, [a[k]]) || a[k] < 1) whole = false;
      if (whole && a[0] < a[2] && a[1] < a[3] && a[3] <= last) append(boxes, { __proto__: null, id: ids[i], area: a });
    }
  }
  return { __proto__: null, name, pinned: !!places, last, boxes };
}

/** The declared relations, each read once into a record of its own. @param {Reads} reads @param {unknown} section
 * @returns {Declared[]} */
function declaredOf(reads, section) {
  const list = items(reads, field(reads, field(reads, section, 'layout'), 'relations')) ?? [];
  /** @type {Declared[]} */ const out = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    append(out, { __proto__: null, rel: field(reads, r, 'rel'), edge: field(reads, r, 'edge'),
      block: field(reads, r, 'block'), blocks: items(reads, field(reads, r, 'blocks')) });
  }
  return out;
}

/** Box indexes from top to bottom, then left to right; equal starts keep block order. @param {Box[]} boxes */
function byPosition(boxes) {
  /** @type {number[]} */ const order = [];
  for (let i = 0; i < boxes.length; i++) append(order, i);
  return sorted(order, (a, b) => boxes[a].area[0] - boxes[b].area[0] || boxes[a].area[1] - boxes[b].area[1] || a - b);
}

/**
 * Offer one candidate per shared edge line and the first placed block from top to bottom, then left to right.
 * The caller can put a candidate in a `relate` op after the author accepts it.
 * @param {Section} section @param {string | Frame} frame @param {Options} [options]
 * @returns {Relation[]}
 */
export function suggestRelations(section, frame, options) {
  return readCall((reads) => {
    const { boxes } = boxesOf(reads, section, frame, options), declared = declaredOf(reads, section);
    /** @type {Relation[]} */ const candidates = [];
    for (let e = 0; e < EDGE_NAMES.length; e++) {
      const edge = EDGE_NAMES[e];
      const at = /** @type {Map<number, number>} */ (construct(SavedMap, []));
      /** @type {string[][]} */ const groups = [];
      for (let i = 0; i < boxes.length; i++) {
        const key = boxes[i].area[EDGE[edge]];
        let g = apply(mapGet, at, [key]);
        if (g === undefined) {
          g = groups.length;
          apply(mapSet, at, [key, g]);
          append(groups, []);
        }
        append(groups[g], boxes[i].id);
      }
      for (let g = 0; g < groups.length; g++) {
        const blocks = groups[g];
        if (blocks.length < 2 || alignedAlready(declared, edge, blocks)) continue;
        append(candidates, { rel: 'align', edge, blocks });
      }
    }
    let led = false;
    for (let i = 0; i < declared.length; i++) if (declared[i].rel === 'lead') led = true;
    const order = byPosition(boxes);
    if (order.length && !led) append(candidates, { rel: 'lead', block: boxes[order[0]].id });
    return candidates;
  });
}

/** Whether a declared align on `edge` already holds every block. @param {Declared[]} declared @param {string} edge
 * @param {string[]} blocks */
function alignedAlready(declared, edge, blocks) {
  for (let i = 0; i < declared.length; i++) {
    const r = declared[i];
    if (r.rel !== 'align' || r.edge !== edge) continue;
    let all = true;
    for (let k = 0; k < blocks.length; k++) if (r.blocks === null || !holds(r.blocks, blocks[k])) all = false;
    if (all) return true;
  }
  return false;
}

/**
 * Plan one undoable batch with the fewest changed places. A lead starts on the earliest row, which it may share.
 * Keep block order and the relative order of visual starts. Rows start at 1, columns stay within 1..cols+1.
 * Pass the resolved boxes as `derived` for an unpinned frame. An unavailable or impossible repair returns [].
 * A relation target needs a grid place in the pinned or resolved boxes. An implicit stack has no editable place.
 * @param {Section} section @param {string | Frame} frame @param {Options} [options]
 * @returns {PlaceOp[]}
 */
export function planRelationRepair(section, frame, options) {
  return readCall((reads) => {
    const relations = declaredOf(reads, section);
    if (!relations.length) return [];
    const { name, pinned, boxes, last } = boxesOf(reads, section, frame, options);
    if (!name || !boxes.length) return [];
    const order = byPosition(boxes);
    /** @type {number[]} */ const visual = [];
    for (let i = 0; i < order.length; i++) append(visual, line(order[i], 0));
    const bounds = layoutBounds(boxes, last, relations, visual);
    const plan = bounds && fewestChanges(boxes, bounds, visual);
    if (!plan || !plan.changed.length) return [];
    const lines = preferOriginal(boxes, visual, plan), id = copyOf(reads, field(reads, section, 'id'));
    /** @type {PlaceOp[]} */ const ops = [];
    for (let i = 0; i < boxes.length; i++) {
      if (!holds(plan.changed, i)) continue;
      /** @type {number[]} */ const area = [];
      for (let k = line(i, 0); k < line(i, 4); k++) append(area, lines[k]);
      append(ops, /** @type {PlaceOp} */ ({ op: 'place', section: id, frame: name, id: boxes[i].id, area }));
    }
    reads.at = 'options';
    if (!pinned) put(ops[0], 'derived', clone(copyOf(reads, field(reads, options, 'derived'))));
    return ops;
  });
}
