// How "+ Block" (palette-mount.js) turns a template the palette planned into one batch of seam 2 ops: an
// insert-after per new block (after the section's last block when no single block is selected), then one place per
// block whose box moves, then the new blocks' places. It never sends append-block: Barkpark appends that to the
// document's top level, outside the section.
// Block order is the reading order (seam 1 rule 8), so the new blocks follow the selected block's template group.
// In each planned frame, rows open below the group's boxes (below every box when appending). Boxes that start
// lower move down by the template's height. Place ops commute per (frame, block) (seam 2 rule 4).
// A new group starts at the page's left edge, the leftmost column a saved box starts at (leftEdge), as the planner
// in block-templates.js starts it, so the two agree even where full-width fallback rows are planned.

import { articleLook } from '../model/article.js';
import { leftEdge, outlineLevel, templateGroupAt } from '../core/block-templates.js';
import { frameAt, isPinned } from '../model/place.js';
import { articleRows } from './article-rows.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./block-palette.js').Insertion} Insertion */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../ops/insert-after.js').InsertAfterOp | PlaceOp} Op */

/**
 * @param {Record<string, Place>} planned @param {Set<string>} fresh @param {string[]} anchors
 * @param {Record<string, Place>} saved the frame's boxes before the insert @param {number} cols
 * @param {boolean} article
 */
function openRows(planned, fresh, anchors, saved, cols, article) {
  // An article has its own columns. Open as many rows as they need before shifting any saved boxes. Keep the original
  // plan intact.
  if (article) {
    const ids = [...fresh], areas = articleRows(ids.map((id) => planned[id].area), cols);
    planned = { ...planned, ...Object.fromEntries(ids.map((id, i) => [id, { area: areas[i] }])) };
  }
  const entries = Object.entries(planned);
  const added = entries.filter(([id]) => fresh.has(id));
  const kept = entries.filter(([id]) => !fresh.has(id));
  const top = added.reduce((min, [, { area }]) => Math.min(min, area[0]), Infinity);
  const left = added.reduce((min, [, { area }]) => Math.min(min, area[1]), Infinity);
  const right = added.reduce((max, [, { area }]) => Math.max(max, area[3]), left);
  const edge = article ? left : Math.min(leftEdge(saved), cols + 1 - (right - left));
  const height = added.reduce((max, [, { area }]) => Math.max(max, area[2]), top) - top;
  const anchorEnd = kept.reduce((end, [id, { area }]) => anchors.includes(id) ? Math.max(end, area[2]) : end, 0);
  let cut = anchorEnd || kept.reduce((end, [, { area }]) => Math.max(end, area[2]), 1);
  // a block across the cut would straddle the new rows: cut below it
  for (let moved = true; moved;) {
    moved = false;
    for (const [, { area: [r0, , r1] }] of kept) if (r0 < cut && cut < r1) { cut = r1; moved = true; }
  }
  /** @type {Record<string, Place>} */ const out = {};
  for (const [id, place] of kept) {
    const [r0, c0, r1, c1] = place.area;
    out[id] = r0 < cut ? place : { ...place, area: [r0 + height, c0, r1 + height, c1] };
  }
  for (const [id, place] of added) {
    const [r0, c0, r1, c1] = place.area;
    out[id] = { ...place, area: [r0 - top + cut, c0 - left + edge, r1 - top + cut, c1 - left + edge] };
  }
  return out;
}

const sameArea = (/** @type {Place | undefined} */ a, /** @type {Place} */ b) =>
  Boolean(a) && JSON.stringify(a?.area) === JSON.stringify(b.area);

/**
 * Turns a palette insertion planned against `base` into one batch of seam 2 ops: an insert-after per new block,
 * chained after the group containing `after` (or the section's last block without a valid anchor), then a place
 * for each moved box in a planned frame, then the new blocks' places. A derived frame's first place carries its
 * derived boxes, which pins it (seam 2 rule 1). Undoing that place unpins it again.
 * @param {Section} base @param {Insertion} insertion @param {string} [after]
 * @returns {Op[]}
 */
export function insertionOps(base, { state, blockIds }, after) {
  const fresh = new Set(blockIds);
  const selected = base.blocks.findIndex(({ id }) => id === after);
  const anchors = selected < 0 ? [] : templateGroupAt(base.blocks, selected);
  const last = anchors.at(-1) ?? base.blocks.at(-1)?.id;
  if (last === undefined) throw new Error('an empty section has no block to insert after');
  const blocks = state.section.blocks.filter(({ id }) => fresh.has(id));
  // A lone Heading takes the level the outline needs where it lands (block-templates.js).
  if (blocks.length === 1 && blocks[0].type === 'heading') {
    blocks[0] = { ...blocks[0], level: outlineLevel(base.blocks, base.blocks.findIndex(({ id }) => id === last)) };
  }
  // The look, not one column: after a row of columns the next block starts at the text's edge, not at theirs.
  const article = articleLook(base);
  /** @type {Op[]} */ const inserts = blocks.map((block, i) => ({
    op: 'insert-after', afterId: i ? blocks[i - 1].id : last, block,
  }));
  /** @type {PlaceOp[]} */ const moved = [];
  /** @type {PlaceOp[]} */ const added = [];
  /** @type {Map<string, Record<string, Place>>} */ const derived = new Map();
  for (const [frame, { places: planned, cols }] of Object.entries(state.section.layout.frames)) {
    if (!planned || !blockIds.some((id) => Object.hasOwn(planned, id))) continue;
    const old = frameAt(base, frame);
    const boxes = isPinned(old) ? old.places
      : Object.fromEntries(Object.entries(planned).filter(([id]) => !fresh.has(id)));
    if (!isPinned(old)) derived.set(frame, boxes);
    const next = openRows(planned, fresh, anchors, boxes, cols, article);
    for (const [id, place] of Object.entries(next)) {
      const op = /** @type {PlaceOp} */ ({ op: 'place', frame, id, area: place.area });
      if (fresh.has(id)) added.push(op);
      else if (!sameArea(boxes[id], place)) moved.push(op);
    }
  }
  const places = [...moved, ...added];
  for (const [frame, boxes] of derived) {
    const first = places.find((op) => op.frame === frame);
    if (first) first.derived = structuredClone(boxes);
  }
  return [...inserts, ...places];
}
