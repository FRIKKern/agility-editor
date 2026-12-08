import { isDataRecord } from '../model/intent.js';
import { readingOrder as gridReadingOrder } from './derive.js';
import { extractOutline } from './outline.js';

/** @typedef {import('./outline.js').OutlineDoc} OutlineDoc */
/** @typedef {import('./outline.js').OutlineBlock} OutlineBlock */
/** @typedef {import('./outline.js').Heading} Heading */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {{ id: string, x: number, y: number, width: number, height: number }} Box */
/** @typedef {{ surface: Surface | 'email', width: number, boxes: readonly Readonly<Box>[],
 *   direction?: 'ltr' | 'rtl', verticalTolerance?: number }} Layout */
/** @typedef {{ blockId: string, visualIndex: number, logicalIndex: number }} Position */
/** @typedef {{ first: Position, second: Position }} Inversion */
/** @typedef {{ code: 'box-coverage', missingBlockIds: string[], unexpectedBlockIds: string[] }
 *   | { code: 'reading-order-drift', inversionScore: number, maxInversionScore: number }
 *   | { code: 'primary-order', inversions: Inversion[] }} Blocker */

export const TIER1_READING_WIDTHS = Object.freeze({
  web: Object.freeze([360, 768, 1280]),
  mail: Object.freeze([375, 600]),
  tui: Object.freeze([80, 100, 160]),
});
const SURFACES = Object.keys(TIER1_READING_WIDTHS);
const CTA_TYPES = new Set(['action', 'button']);

/** @param {OutlineDoc} doc */
function authoredBlocks(doc) {
  /** @type {Map<string, OutlineBlock>} */ const byId = new Map();
  /** @param {readonly OutlineBlock[] | undefined} blocks */
  function visit(blocks) {
    if (!Array.isArray(blocks)) throw new TypeError('expected an authored block list');
    for (const block of blocks) {
      if (block?.type === 'section') {
        visit(block.blocks);
      } else {
        if (typeof block?.id !== 'string' || !block.id.trim() || byId.has(block.id)) {
          throw new TypeError('authored blocks need unique, nonempty IDs');
        }
        byId.set(block.id, block);
      }
    }
  }
  if (doc?.sections) {
    for (const section of doc.sections) visit(section.blocks);
  } else {
    visit(doc?.blocks);
  }
  return byId;
}

/** @param {OutlineBlock} block @param {Heading | undefined} heading */
function isPrimary(block, heading) {
  const intent = isDataRecord(block.intent) ? block.intent : undefined;
  const priority = intent?.emphasis ?? block.priority;
  if (heading) return heading.level === 1 || priority === 'primary';
  const isCta = CTA_TYPES.has(block.type) || (intent?.role ?? block.role) === 'cta';
  return isCta && priority !== 'secondary' && priority !== 'tertiary';
}

/** @param {readonly string[]} order @param {Map<string, Heading>} headings */
function headingPath(order, headings) {
  /** @type {Heading[]} */ const parents = [];
  return order.flatMap((id) => {
    const heading = headings.get(id);
    if (!heading) return [];
    const { blockId, level } = heading;
    while (parents.length && parents.at(-1).level >= level) parents.pop();
    const parentBlockId = parents.at(-1)?.blockId ?? null;
    parents.push(heading);
    return [{ blockId, level, parentBlockId }];
  });
}

/** @param {Layout} layout */
function layoutIdentity({ surface, width, direction = 'ltr' }) {
  const canonical = surface === 'email' ? 'mail' : surface;
  if (!SURFACES.includes(canonical)) throw new RangeError('expected a web, mail or tui surface');
  if (!Number.isFinite(width) || width <= 0 || (canonical === 'tui' && !Number.isSafeInteger(width))) {
    throw new RangeError('expected a positive viewport width in pixels or whole terminal columns');
  }
  if (direction !== 'ltr' && direction !== 'rtl') throw new RangeError('expected ltr or rtl direction');
  return { surface: canonical, width, direction };
}

/** @param {Layout} layout @param {readonly string[]} logicalOrder @param {Map<string, number>} logicalIndex */
function visualReadingOrder({ boxes, direction, verticalTolerance = 0 }, logicalOrder, logicalIndex) {
  if (!Array.isArray(boxes)) throw new TypeError('expected a list of measured boxes');
  if (!Number.isFinite(verticalTolerance) || verticalTolerance < 0) {
    throw new RangeError('expected a finite, nonnegative vertical tolerance');
  }
  /** @type {Map<string, [string, Area]>} */ const byId = new Map();
  for (const box of boxes) {
    if (typeof box?.id !== 'string' || !box.id.trim() || byId.has(box.id)) {
      throw new TypeError('measured boxes need unique, nonempty IDs');
    }
    const { id, x, y, width, height } = box;
    const right = x + width, bottom = y + height;
    const bandEnd = bottom + verticalTolerance;
    if (![x, y, width, height, right, bandEnd].every(Number.isFinite) || right <= x || bottom <= y) {
      throw new RangeError('expected finite box coordinates and positive extents');
    }
    // The grid deriver accepts numeric edges. Reflect the inline axis for right-to-left layouts.
    const area = direction === 'rtl' ? [y, -right, bandEnd, -x] : [y, x, bandEnd, right];
    byId.set(id, [id, /** @type {Area} */ (area)]);
  }
  const missingBlockIds = logicalOrder.filter((id) => !byId.has(id));
  const unexpectedBlockIds = [...byId.keys()].filter((id) => !logicalIndex.has(id)).sort();
  const entries = [...logicalOrder, ...unexpectedBlockIds].filter((id) => byId.has(id)).map((id) => byId.get(id));
  // Preserve top-to-bottom order when boxes in a band share their inline start edge.
  entries.sort(([, a], [, b]) => a[0] - b[0]);
  const visualOrder = gridReadingOrder(entries).map(([id]) => id);
  return { visualOrder, missingBlockIds, unexpectedBlockIds };
}

/** @param {Position[]} positions */
function inversionPairs(positions) {
  /** @type {Inversion[]} */ const inversions = [];
  for (const [index, first] of positions.entries()) {
    for (let next = index + 1; next < positions.length; next++) {
      const second = positions[next];
      if (first.logicalIndex > second.logicalIndex) inversions.push({ first, second });
    }
  }
  return inversions;
}

/** @param {ReturnType<typeof headingPath>} logical @param {ReturnType<typeof headingPath>} visual */
function compareHeadings(logical, visual) {
  const parents = new Map(logical.map(({ blockId, parentBlockId }) => [blockId, parentBlockId]));
  const parentChanges = visual.flatMap(({ blockId, parentBlockId }) => {
    const logicalParentId = parents.get(blockId);
    return parentBlockId === logicalParentId ? [] : [{ blockId, logicalParentId, visualParentId: parentBlockId }];
  });
  const orderMatches = logical.length === visual.length
    && logical.every(({ blockId }, i) => blockId === visual[i].blockId);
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
export function analyzeReadingOutline(doc, layouts, { maxInversionScore = 0.1 } = {}) {
  if (!Number.isFinite(maxInversionScore) || maxInversionScore < 0 || maxInversionScore > 1) {
    throw new RangeError('expected an inversion limit from 0 to 1');
  }
  if (!Array.isArray(layouts) || !layouts.length) throw new TypeError('expected at least one measured layout');
  const blocks = authoredBlocks(doc);
  const { flat, readingOrder: logicalOrder } = extractOutline(doc);
  const logicalIndex = new Map(logicalOrder.map((id, index) => [id, index]));
  const headings = new Map(flat.map((heading) => [heading.blockId, heading]));
  const logicalHeadings = headingPath(logicalOrder, headings);
  const primary = new Set(logicalOrder.filter((id) => isPrimary(blocks.get(id), headings.get(id))));
  const seen = new Set();

  const results = Array.from(layouts, (layout) => {
    const { surface, width, direction } = layoutIdentity(layout);
    const key = `${surface}:${width}:${direction}`;
    if (seen.has(key)) throw new TypeError('duplicate surface, width and direction');
    seen.add(key);
    const { visualOrder, missingBlockIds, unexpectedBlockIds } = visualReadingOrder(layout, logicalOrder, logicalIndex);
    const positions = visualOrder.flatMap((blockId, visualIndex) => logicalIndex.has(blockId)
      ? [{ blockId, visualIndex, logicalIndex: logicalIndex.get(blockId) }] : []);
    const inversions = inversionPairs(positions);
    const inversionCount = inversions.length;
    const count = positions.length;
    const pairCount = count < 2 ? 0 : count * (count - 1) / 2;
    const inversionScore = pairCount ? inversionCount / pairCount : 0;
    const kendallTau = 1 - 2 * inversionScore;
    const headingOutline = compareHeadings(logicalHeadings, headingPath(visualOrder, headings));
    const primaryInversions = inversions.filter(({ first, second }) => primary.has(first.blockId)
      || primary.has(second.blockId));
    /** @type {Blocker[]} */ const blockers = [];
    if (missingBlockIds.length || unexpectedBlockIds.length) {
      blockers.push({ code: 'box-coverage', missingBlockIds, unexpectedBlockIds });
    }
    if (inversionScore > maxInversionScore) {
      blockers.push({ code: 'reading-order-drift', inversionScore, maxInversionScore });
    }
    if (primaryInversions.length) blockers.push({ code: 'primary-order', inversions: primaryInversions });
    return { surface, width, direction, visualOrder, inversions, inversionCount, pairCount, inversionScore,
      kendallTau, headingOutline, blockers };
  });
  results.sort((a, b) => SURFACES.indexOf(a.surface) - SURFACES.indexOf(b.surface) || a.width - b.width
    || Number(a.direction === 'rtl') - Number(b.direction === 'rtl'));
  return { logicalOrder, layouts: results, safe: results.every(({ blockers }) => blockers.length === 0) };
}
