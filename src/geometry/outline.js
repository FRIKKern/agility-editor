// Document outline and jump targets. The caller supplies the document and any measured frame bounds.

import { resolveBlockValue } from '../model/binding.js';
import { isPinned } from '../model/place.js';
import { readingOrder as gridReadingOrder } from './derive.js';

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

/** @template T @param {Record<string, T>} table @param {string} key @returns {T | undefined} */
const own = (table, key) => table && Object.hasOwn(table, key) ? table[key] : undefined;

/** @param {readonly number[]} area @returns {area is Area} */
function isGridArea(area) {
  return Array.isArray(area) && area.length === 4 && [...area].every((n) => Number.isInteger(n) && n >= 1)
    && area[0] < area[2] && area[1] < area[3];
}

/** @param {BlockContainer} container @param {string} [name] */
function visualBlocks(container, name) {
  const blocks = container.blocks ?? [];
  const frames = container.layout?.mode === 'place' ? container.layout.frames : undefined;
  if (!frames) return blocks;
  const available = Object.values(frames);
  const ref = available.find((frame) => frame?.ref === true);
  const active = own(frames, name) ?? ref ?? available[0];
  // The compact suggestion stacks the reference's visual order.
  const places = isPinned(active) ? active.places : ref?.places;
  if (!places) return blocks;

  /** @type {[string, Area][]} */ const placed = [];
  /** @type {OutlineBlock[]} */ const unplaced = [];
  const byId = new Map();
  for (const block of blocks) {
    const area = own(places, block.id)?.area;
    if (isGridArea(area)) {
      placed.push([block.id, area]);
      byId.set(block.id, block);
    } else {
      unplaced.push(block);
    }
  }
  return [...gridReadingOrder(placed).map(([id]) => byId.get(id)), ...unplaced];
}

/** @param {OutlineDoc} doc @param {OutlineOptions} [opts] @returns {Location[]} */
function blockLocations(doc, opts) {
  /** @type {Location[]} */ const locations = [];
  /** @param {BlockContainer} container @param {string | null} sectionId */
  function visit(container, sectionId) {
    const blocks = opts?.order === 'visual' ? visualBlocks(container, opts.frame) : container.blocks ?? [];
    for (const block of blocks) {
      if (block.type === 'section') visit(block, block.id);
      else locations.push({ block, sectionId });
    }
  }
  if (doc?.sections) {
    for (const section of doc.sections) visit(section, section.id);
  } else if (doc) {
    visit(doc, doc.type === 'section' && typeof doc.id === 'string' ? doc.id : null);
  }
  return locations;
}

/**
 * Content block IDs in authored order (seam 1 rule 8). The opt-in visual order reads the chosen frame's overlapping
 * row bands left to right and appends unplaced blocks in authored order. Section containers keep their sequence.
 * @param {OutlineDoc} doc A page with sections, a section, or a flow document with blocks.
 * @param {OutlineOptions} [opts]
 */
export function computeOutlineReadingOrder(doc, opts) {
  return blockLocations(doc, opts).map(({ block }) => block.id);
}

const ASCII = { æ: 'ae', œ: 'oe', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

/** @param {string} text */
function slugBase(text) {
  return text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[æœßøłđðþı]/g, (ch) => ASCII[ch])
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'heading';
}

/**
 * Scan headings in authored order so switching frames preserves each anchor. Parentage in the returned tree follows
 * the requested order: the closest previous heading with a lower level is the parent.
 * @param {OutlineDoc} doc
 * @param {OutlineOptions} [opts] values supplies field data when it lives outside the document's block container.
 * @returns {Outline}
 */
export function extractOutline(doc, opts) {
  const authored = blockLocations(doc);
  /** @type {Map<OutlineBlock, Heading>} */ const headings = new Map();
  const used = new Set();
  const nextSuffix = new Map();
  for (const { block, sectionId } of authored) {
    if (block.type !== 'heading' && typeof block.heading !== 'string') continue;
    const raw = block.level;
    const level = typeof raw === 'number' && Number.isFinite(raw) ? Math.min(6, Math.max(1, Math.round(raw))) : 2;
    const source = block.type === 'heading' ? block : { ...block, type: 'heading' };
    const value = resolveBlockValue(source, opts?.values ?? doc);
    const text = typeof value === 'string' ? value.trim() : '';
    const base = slugBase(text);
    let slug = base;
    let n = nextSuffix.get(base) ?? 2;
    while (used.has(slug)) slug = `${base}-${n++}`;
    used.add(slug);
    nextSuffix.set(base, n);
    /** @type {Heading} */ const heading = { blockId: block.id, sectionId, level, text, slug };
    if (typeof block.binding?.field === 'string') heading.binding = { ...block.binding };
    headings.set(block, heading);
  }

  /** @type {Outline} */ const outline = { readingOrder: [], flat: [], tree: [] };
  /** @type {OutlineNode[]} */ const parents = [];
  for (const { block } of opts?.order === 'visual' ? blockLocations(doc, opts) : authored) {
    outline.readingOrder.push(block.id);
    const heading = headings.get(block);
    if (!heading) continue;
    outline.flat.push(heading);
    while (parents.length && parents.at(-1).level >= heading.level) parents.pop();
    const node = { ...heading, children: [] };
    (parents.at(-1)?.children ?? outline.tree).push(node);
    parents.push(node);
  }
  return outline;
}

/** Findings name the offending block. The first heading is expected to start at level one.
 * @param {Outline} outline @returns {HeadingFinding[]}
 */
export function detectHeadingSkips(outline) {
  /** @type {HeadingFinding[]} */ const findings = [];
  /** @type {Heading | undefined} */ let prev;
  /** @type {string | undefined} */ let firstH1;
  for (const heading of outline.flat) {
    const { blockId, level, text } = heading;
    const expectedLevel = (prev?.level ?? 0) + 1;
    if (level > expectedLevel) {
      findings.push({
        code: 'skipped-heading-level', blockId, previousBlockId: prev?.blockId ?? null, expectedLevel, level,
      });
    }
    if (!/[\p{L}\p{N}]/u.test(text)) findings.push({ code: 'empty-heading', blockId });
    if (level === 1) {
      if (firstH1 === undefined) firstH1 = blockId;
      else findings.push({ code: 'duplicate-h1', blockId, firstBlockId: firstH1 });
    }
    prev = heading;
  }
  return findings;
}

/** @param {MeasuredBounds | undefined} box @returns {box is MeasuredBounds} */
function visible(box) {
  return box?.visible !== false && [box?.x, box?.y, box?.w, box?.h].every(Number.isFinite) && box.w > 0 && box.h > 0;
}

/**
 * Jump to the heading, its enclosing section, or the nearest measured block in reading order (earlier wins ties).
 * The active frame's own bounds are the final fallback. Measurements use one coordinate space.
 * @param {Outline} outline @param {string} slug @param {FrameBounds} [frameBounds] @returns {JumpTarget | null}
 */
export function resolveOutlineAnchor(outline, slug, frameBounds = {}) {
  const anchor = slug.replace(/^#/, '');
  const heading = outline.flat.find((entry) => entry.slug === anchor);
  if (!heading) return null;
  const { blockId, sectionId } = heading;
  const { blocks, sections, frame } = frameBounds;
  const jump = (/** @type {string | null} */ targetId, /** @type {Rect} */ { x, y, w, h }) =>
    ({ slug: heading.slug, blockId, targetId, x, y, bounds: { x, y, w, h } });

  const exact = own(blocks, blockId);
  if (visible(exact)) return jump(blockId, exact);
  const section = sectionId === null ? undefined : own(sections, sectionId);
  if (visible(section)) return jump(sectionId, section);

  const order = outline.readingOrder;
  const from = order.indexOf(blockId);
  for (let distance = 1; from >= 0 && (from - distance >= 0 || from + distance < order.length); distance++) {
    for (const at of [from - distance, from + distance]) {
      if (at < 0 || at >= order.length) continue;
      const id = order[at];
      const box = own(blocks, id);
      if (visible(box)) return jump(id, box);
    }
  }
  return visible(frame) ? jump(null, frame) : null;
}
