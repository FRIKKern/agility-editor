// Documents, layouts and boxes are read as own data once per call through one reader (reading-outline-read.js): no
// getter, iterator, prototype, replaced built-in or proxy trap decides an order, a score or a blocker. Loops are
// indexed over fresh lists, and no Array, Map or Set member a page could replace runs.
import { readingOrder as gridReadingOrder } from './derive.js';
import { call, push, put, reader } from './outline-read.js';
import {
  authoredBlocks, isPrimary, layoutIdentity, mapGet, mapHas, mapSet, measuredBoxes, rankOf, SavedRangeError,
  SavedTypeError,
} from './reading-outline-read.js';

/** @typedef {import('./outline.js').OutlineDoc} OutlineDoc */
/** @typedef {import('./outline.js').OutlineBlock} OutlineBlock */
/** @typedef {import('./reading-outline-read.js').Heading} Heading */
/** @typedef {import('./outline-read.js').Read} Read */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {{ id: string, x: number, y: number, width: number, height: number }} Box */
/** @typedef {{ surface: Surface | 'email', width: number, boxes: readonly Readonly<Box>[],
 *   direction?: 'ltr' | 'rtl', verticalTolerance?: number }} Layout */
/** @typedef {{ blockId: string, visualIndex: number, logicalIndex: number }} Position */
/** @typedef {{ first: Position, second: Position }} Inversion */
/** @typedef {{ blockId: string, level: number, parentBlockId: string | null }} PathHeading */
/** @typedef {{ surface: Surface, width: number, direction: 'ltr' | 'rtl', visualOrder: string[],
 *   inversions: Inversion[], inversionCount: number, pairCount: number, inversionScore: number, kendallTau: number,
 *   headingOutline: ReturnType<typeof compareHeadings>, blockers: Blocker[] }} LayoutResult */
/** @typedef {{ code: 'box-coverage', missingBlockIds: string[], unexpectedBlockIds: string[] }
 *   | { code: 'reading-order-drift', inversionScore: number, maxInversionScore: number }
 *   | { code: 'primary-order', inversions: Inversion[] }} Blocker */

export const TIER1_READING_WIDTHS = Object.freeze({
  web: Object.freeze([360, 768, 1280]),
  mail: Object.freeze([375, 600]),
  tui: Object.freeze([80, 100, 160]),
});
const isFiniteNumber = Number.isFinite, SavedMap = Map, construct = Reflect.construct;
/** @template K, V @returns {Map<K, V>} */
function newMap() {
  return /** @type {Map<K, V>} */ (construct(SavedMap, []));
}

/** Stable insertion sort in place. @template T @param {T[]} list @param {(a: T, b: T) => boolean} before */
function sortBy(list, before) {
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    let j = i - 1;
    for (; j >= 0 && before(item, list[j]); j--) put(list, j + 1, list[j]);
    put(list, j + 1, item);
  }
}

/** @param {readonly string[]} order @param {Map<string, Heading>} headings */
function headingPath(order, headings) {
  /** @type {Heading[]} */ const parents = [];
  /** @type {{ blockId: string, level: number, parentBlockId: string | null }[]} */ const out = [];
  for (let i = 0; i < order.length; i++) {
    const heading = call(mapGet, headings, [order[i]]);
    if (!heading) continue;
    const { blockId, level } = heading;
    while (parents.length && parents[parents.length - 1].level >= level) parents.length -= 1;
    const parentBlockId = parents.length ? parents[parents.length - 1].blockId : null;
    push(parents, heading);
    push(out, { blockId, level, parentBlockId });
  }
  return out;
}

/** @param {Read} read @param {unknown} layout @param {'ltr' | 'rtl'} direction @param {readonly string[]} logicalOrder
 * @param {Map<string, number>} logicalIndex */
function visualReadingOrder(read, layout, direction, logicalOrder, logicalIndex) {
  const byId = measuredBoxes(read, layout, direction);
  /** @type {string[]} */ const missingBlockIds = [], unexpectedBlockIds = [], visualOrder = [];
  /** @type {[string, Area][]} */ const entries = [];
  for (let i = 0; i < logicalOrder.length; i++) {
    const entry = call(mapGet, byId, [logicalOrder[i]]);
    if (entry === undefined) push(missingBlockIds, logicalOrder[i]);
    else push(entries, entry);
  }
  call(mapForEach, byId, [(/** @type {[string, Area]} */ entry, /** @type {string} */ id) => {
    if (!call(mapHas, logicalIndex, [id])) push(unexpectedBlockIds, id);
  }]);
  sortBy(unexpectedBlockIds, (a, b) => a < b);
  for (let i = 0; i < unexpectedBlockIds.length; i++) push(entries, call(mapGet, byId, [unexpectedBlockIds[i]]));
  // Preserve top-to-bottom order when boxes in a band share their inline start edge.
  sortBy(entries, (a, b) => a[1][0] < b[1][0]);
  const ordered = gridReadingOrder(entries);
  for (let i = 0; i < ordered.length; i++) push(visualOrder, ordered[i][0]);
  return { visualOrder, missingBlockIds, unexpectedBlockIds };
}
const mapForEach = SavedMap.prototype.forEach;

/** @param {Position[]} positions */
function inversionPairs(positions) {
  /** @type {Inversion[]} */ const inversions = [];
  for (let index = 0; index < positions.length; index++) {
    const first = positions[index];
    for (let next = index + 1; next < positions.length; next++) {
      const second = positions[next];
      if (first.logicalIndex > second.logicalIndex) push(inversions, { first, second });
    }
  }
  return inversions;
}

/** @param {ReturnType<typeof headingPath>} logical @param {ReturnType<typeof headingPath>} visual */
function compareHeadings(logical, visual) {
  const parents = newMap();
  for (let i = 0; i < logical.length; i++) call(mapSet, parents, [logical[i].blockId, logical[i].parentBlockId]);
  /** @type {{ blockId: string, logicalParentId: string | null | undefined, visualParentId: string | null }[]} */
  const parentChanges = [];
  for (let i = 0; i < visual.length; i++) {
    const { blockId, parentBlockId } = visual[i], logicalParentId = call(mapGet, parents, [blockId]);
    if (parentBlockId === logicalParentId) continue;
    push(parentChanges, { blockId, logicalParentId, visualParentId: parentBlockId });
  }
  let orderMatches = logical.length === visual.length;
  for (let i = 0; orderMatches && i < logical.length; i++) orderMatches = logical[i].blockId === visual[i].blockId;
  return { logical, visual, orderMatches, parentChanges };
}

/**
 * Compare measured layouts with the authored block and heading order. Supply one box per rendered block, with
 * coordinates in a common space per layout (CSS pixels or terminal cells). Rows are chains of vertical overlaps.
 * A positive tolerance also joins consecutive boxes across gaps strictly smaller than that tolerance. Within a row,
 * read from the inline start edge, then from the top edge. Exact ties follow authored order, then ID order for
 * unexpected boxes.
 *
 * Results are ordered by surface, width and direction. Supply any subset of the Tier-1 widths or additional widths.
 * Pairs use zero-based indices into the full visual and logical orders. Scores use only IDs present in both orders.
 * Inversion score is the share of reversed pairs. Kendall tau is 1 minus twice that share (1 for fewer than 2 IDs).
 * Stage 1 blocks on incomplete coverage, a score strictly above the limit, or any inversion involving an H1,
 * an explicitly primary heading, or a CTA. Authored secondary and tertiary CTAs use the standard drift limit.
 * @param {OutlineDoc} doc
 * @param {readonly Readonly<Layout>[]} layouts
 * @param {{ maxInversionScore?: number }} [options]
 */
export function analyzeReadingOutline(doc, layouts, options) {
  const read = reader(), given = read.field(options, 'maxInversionScore');
  const maxInversionScore = given === undefined ? 0.1 : given;
  if (!isFiniteNumber(maxInversionScore) || maxInversionScore < 0 || maxInversionScore > 1) {
    throw new SavedRangeError('expected an inversion limit from 0 to 1');
  }
  const list = read.list(layouts);
  if (list === null || !list.length) throw new SavedTypeError('expected at least one measured layout');
  const { order: logicalOrder, blocks, headings } = authoredBlocks(read, doc);
  const logicalIndex = newMap(), primary = newMap(), seen = newMap();
  for (let i = 0; i < logicalOrder.length; i++) {
    const id = logicalOrder[i];
    call(mapSet, logicalIndex, [id, i]);
    if (isPrimary(read, call(mapGet, blocks, [id]), call(mapGet, headings, [id]))) call(mapSet, primary, [id, true]);
  }
  const logicalHeadings = headingPath(logicalOrder, headings);

  /** @type {LayoutResult[]} */ const results = [];
  for (let l = 0; l < list.length; l++) {
    const layout = list[l], { surface, width, direction } = layoutIdentity(read, layout);
    const key = `${surface}:${width}:${direction}`;
    if (call(mapHas, seen, [key])) throw new SavedTypeError('duplicate surface, width and direction');
    call(mapSet, seen, [key, true]);
    const { visualOrder, missingBlockIds, unexpectedBlockIds } = visualReadingOrder(read, layout, direction,
      logicalOrder, logicalIndex);
    /** @type {Position[]} */ const positions = [];
    for (let visualIndex = 0; visualIndex < visualOrder.length; visualIndex++) {
      const blockId = visualOrder[visualIndex], index = call(mapGet, logicalIndex, [blockId]);
      if (index !== undefined) push(positions, { blockId, visualIndex, logicalIndex: index });
    }
    const inversions = inversionPairs(positions);
    const inversionCount = inversions.length;
    const count = positions.length;
    const pairCount = count < 2 ? 0 : count * (count - 1) / 2;
    const inversionScore = pairCount ? inversionCount / pairCount : 0;
    const kendallTau = 1 - 2 * inversionScore;
    const headingOutline = compareHeadings(logicalHeadings, headingPath(visualOrder, headings));
    /** @type {Inversion[]} */ const primaryInversions = [];
    for (let i = 0; i < inversions.length; i++) {
      const { first, second } = inversions[i];
      if (call(mapHas, primary, [first.blockId]) || call(mapHas, primary, [second.blockId])) {
        push(primaryInversions, inversions[i]);
      }
    }
    /** @type {Blocker[]} */ const blockers = [];
    if (missingBlockIds.length || unexpectedBlockIds.length) {
      push(blockers, { code: 'box-coverage', missingBlockIds, unexpectedBlockIds });
    }
    if (inversionScore > maxInversionScore) {
      push(blockers, { code: 'reading-order-drift', inversionScore, maxInversionScore });
    }
    if (primaryInversions.length) push(blockers, { code: 'primary-order', inversions: primaryInversions });
    push(results, { surface, width, direction, visualOrder, inversions, inversionCount, pairCount, inversionScore,
      kendallTau, headingOutline, blockers });
  }
  sortBy(results, (a, b) => (rankOf(a.surface) - rankOf(b.surface) || a.width - b.width
    || (a.direction === 'rtl' ? 1 : 0) - (b.direction === 'rtl' ? 1 : 0)) < 0);
  let safe = true;
  for (let i = 0; safe && i < results.length; i++) safe = results[i].blockers.length === 0;
  return { logicalOrder, layouts: results, safe };
}
