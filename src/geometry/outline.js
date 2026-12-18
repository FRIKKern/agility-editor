// Document outline and jump targets. The caller supplies the document and any measured frame bounds. Each call reads
// its inputs as own enumerable data through one reader (outline-read.js): no getter, iterator, prototype or replaced
// built-in decides an order, heading, finding or jump, and a hostile or revoked proxy reads as absent data. The one
// live helper, resolveBlockValue, gets copies with no prototype.

import { resolveBlockValue } from '../model/binding.js';
import { blockLocations, ordered } from './outline-walk.js';
import {
  call, hasWord, isFiniteNumber, isObject, levelOf, newMap, newSet, push, put, reader, saved, slugBase,
} from './outline-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ ref?: boolean, places?: Record<string, { area: readonly number[] }> }} GridFrame */
/** @typedef {{ blocks?: readonly OutlineBlock[], layout?: { mode: string, frames?: Record<string, GridFrame> } }}
 * BlockContainer */
/** @typedef {BindingBlock & BlockContainer} OutlineBlock */
/** @typedef {BlockContainer & { id: string }} OutlineSection */
/** @typedef {DocValues & BlockContainer & { sections?: readonly OutlineSection[] }} OutlineDoc */
/** @typedef {{ order?: 'document' | 'visual', frame?: string, values?: DocValues }} OutlineOptions */
/** @typedef {{ block: OutlineBlock, sectionId: string | null }} Location */
/** @typedef {{ blockId: string, sectionId: string | null, level: number, text: string, slug: string,
 *   binding?: FieldBinding }} Heading */
/** @typedef {Heading & { children: OutlineNode[] }} OutlineNode */
/** @typedef {{ readingOrder: string[], flat: Heading[], tree: OutlineNode[] }} Outline */
/** @typedef {({ code: 'skipped-heading-level', blockId: string, previousBlockId: string | null,
 *   expectedLevel: number, level: number } | { code: 'empty-heading', blockId: string }
 *   | { code: 'duplicate-h1', blockId: string, firstBlockId: string })} HeadingFinding */
/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */
/** @typedef {Rect & { visible?: boolean }} MeasuredBounds */
/** @typedef {{ blocks?: Record<string, MeasuredBounds>, sections?: Record<string, MeasuredBounds>,
 *   frame?: MeasuredBounds }} FrameBounds */
/** @typedef {{ slug: string, blockId: string, targetId: string | null, x: number, y: number, bounds: Rect }}
 * JumpTarget */

/** @typedef {import('./outline-read.js').Read} Read */
const { mapGet, mapSet, setHas, setAdd, trim, slice } = saved;

/**
 * Content block IDs in authored order (seam 1 rule 8). The opt-in visual order reads the chosen frame's overlapping
 * row bands left to right and appends unplaced blocks in authored order. Section containers keep their sequence.
 * @param {OutlineDoc} doc A page with sections, a section, or a flow document with blocks.
 * @param {OutlineOptions} [opts] @returns {string[]}
 */
export function computeOutlineReadingOrder(doc, opts) {
  const read = reader(), locations = ordered(read, doc, opts), ids = [];
  for (let i = 0; i < locations.length; i++) push(ids, read.field(locations[i].block, 'id'));
  return ids;
}

/** For resolveBlockValue: no prototype, binding copied. @param {Read} read @param {unknown} block */
function blockCopy(read, block) {
  const copy = read.copy({ __proto__: null }, block), binding = read.field(block, 'binding');
  if (isObject(binding)) put(copy, 'binding', read.copy({ __proto__: null }, binding));
  if (read.field(block, 'type') !== 'heading') put(copy, 'type', 'heading');
  return copy;
}

/**
 * Scan headings in authored order so switching frames preserves each anchor. Parentage in the returned tree follows
 * the requested order: the closest previous heading with a lower level is the parent.
 * @param {OutlineDoc} doc
 * @param {OutlineOptions} [opts] values supplies field data when it lives outside the document's block container.
 * @returns {Outline}
 */
export function extractOutline(doc, opts) {
  const read = reader(), authored = blockLocations(read, doc, opts, false), given = read.field(opts, 'values');
  const values = read.copy({ __proto__: null }, given === undefined || given === null ? doc : given);
  /** @type {Map<unknown, Heading>} */ const headings = newMap();
  const used = newSet(), nextSuffix = newMap();
  for (let i = 0; i < authored.length; i++) {
    const { block, sectionId } = authored[i];
    if (read.field(block, 'type') !== 'heading' && typeof read.field(block, 'heading') !== 'string') continue;
    const value = resolveBlockValue(blockCopy(read, block), values);
    const text = typeof value === 'string' ? call(trim, value, []) : '', base = slugBase(text);
    let slug = base, n = call(mapGet, nextSuffix, [base]) ?? 2;
    while (call(setHas, used, [slug])) slug = `${base}-${n++}`;
    call(setAdd, used, [slug]);
    call(mapSet, nextSuffix, [base, n]);
    const level = levelOf(read.field(block, 'level')), blockId = read.field(block, 'id');
    /** @type {Heading} */ const heading = { blockId, sectionId, level, text, slug };
    const binding = read.field(block, 'binding');
    if (typeof read.field(binding, 'field') === 'string') put(heading, 'binding', read.copy({}, binding));
    call(mapSet, headings, [block, heading]);
  }

  /** @type {Outline} */ const outline = { readingOrder: [], flat: [], tree: [] };
  /** @type {OutlineNode[]} */ const parents = [];
  const order = read.field(opts, 'order') === 'visual' ? ordered(read, doc, opts) : authored;
  for (let i = 0; i < order.length; i++) {
    const block = order[i].block;
    push(outline.readingOrder, read.field(block, 'id'));
    const heading = call(mapGet, headings, [block]);
    if (heading === undefined) continue;
    push(outline.flat, heading);
    while (parents.length > 0 && parents[parents.length - 1].level >= heading.level) parents.length -= 1;
    const node = { ...heading, children: [] };
    push(parents.length > 0 ? parents[parents.length - 1].children : outline.tree, node);
    push(parents, node);
  }
  return outline;
}

/** Findings name the offending block. The first heading is expected to start at level one. A level that is no
 * number skips nothing; text that is no string is empty.
 * @param {Outline} outline @returns {HeadingFinding[]}
 */
export function detectHeadingSkips(outline) {
  const read = reader(), flat = read.list(read.field(outline, 'flat')) ?? [];
  /** @type {HeadingFinding[]} */ const findings = [];
  let prev, firstH1;
  for (let i = 0; i < flat.length; i++) {
    const h = flat[i], blockId = read.field(h, 'blockId'), level = read.field(h, 'level'), text = read.field(h, 'text');
    const before = prev === undefined ? 0 : read.field(prev, 'level');
    const expectedLevel = (typeof before === 'number' ? before : before === undefined || before === null ? 0 : NaN) + 1;
    if (typeof level === 'number' && level > expectedLevel) {
      const previousBlockId = prev === undefined ? null : read.field(prev, 'blockId') ?? null;
      push(findings, { code: 'skipped-heading-level', blockId, previousBlockId, expectedLevel, level });
    }
    if (!hasWord(typeof text === 'string' ? text : '')) push(findings, { code: 'empty-heading', blockId });
    if (level === 1) {
      if (firstH1 === undefined) firstH1 = blockId;
      else push(findings, { code: 'duplicate-h1', blockId, firstBlockId: firstH1 });
    }
    prev = h;
  }
  return findings;
}

/** @param {Read} read @param {unknown} box */
function visible(read, box) {
  const x = read.field(box, 'x'), y = read.field(box, 'y'), w = read.field(box, 'w'), h = read.field(box, 'h');
  return read.field(box, 'visible') !== false && isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(w)
    && isFiniteNumber(h) && w > 0 && h > 0;
}

/**
 * Jump to the heading, its enclosing section, or the nearest measured block in reading order (earlier wins ties).
 * The active frame's own bounds are the final fallback. Measurements use one coordinate space.
 * @param {Outline} outline @param {string} slug @param {FrameBounds} [frameBounds] @returns {JumpTarget | null}
 */
export function resolveOutlineAnchor(outline, slug, frameBounds = {}) {
  if (typeof slug !== 'string') return null;
  const read = reader(), anchor = call(slice, slug, [0, 1]) === '#' ? call(slice, slug, [1]) : slug;
  const flat = read.list(read.field(outline, 'flat')) ?? [];
  let heading;
  for (let i = 0; heading === undefined && i < flat.length; i++) {
    if (read.field(flat[i], 'slug') === anchor) heading = flat[i];
  }
  if (heading === undefined) return null;
  const blockId = read.field(heading, 'blockId'), sectionId = read.field(heading, 'sectionId');
  const blocks = read.field(frameBounds, 'blocks'), sections = read.field(frameBounds, 'sections');
  const frame = read.field(frameBounds, 'frame');
  const at = (/** @type {any} */ table, /** @type {any} */ id) =>
    (typeof id === 'string' ? read.field(table, id) : undefined);
  const jump = (/** @type {any} */ targetId, /** @type {any} */ box) => {
    const x = read.field(box, 'x'), y = read.field(box, 'y'), w = read.field(box, 'w'), h = read.field(box, 'h');
    return { slug: anchor, blockId, targetId, x, y, bounds: { x, y, w, h } };
  };

  const exact = at(blocks, blockId);
  if (visible(read, exact)) return jump(blockId, exact);
  const section = sectionId === null ? undefined : at(sections, sectionId);
  if (visible(read, section)) return jump(sectionId, section);

  const order = read.list(read.field(outline, 'readingOrder')) ?? [];
  let from = -1;
  for (let i = 0; from < 0 && i < order.length; i++) if (order[i] === blockId) from = i;
  for (let distance = 1; from >= 0 && (from - distance >= 0 || from + distance < order.length); distance++) {
    for (let side = 0; side < 2; side++) {
      const i = side === 0 ? from - distance : from + distance;
      if (i < 0 || i >= order.length) continue;
      const box = at(blocks, order[i]);
      if (visible(read, box)) return jump(order[i], box);
    }
  }
  return visible(read, frame) ? jump(null, frame) : null;
}
