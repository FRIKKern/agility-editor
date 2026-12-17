// STRESS-1 preflight for seam 1. The projection uses equal content columns, synthetic text and media sizes,
// and minimum row tracks. The judge's browser measurements are the page proof.
import { frameAt, frameNames, isPinned, validateSection } from '../model/place.js';
import { compactSuggestion } from './compact-policy.js';
import { WIDTH, checkStressFrame, mirrorArea, put } from './stress-frame.js';

export { checkStressFrame, mirrorArea };
// Taken at load, so a page that replaces Map or its methods later changes no row track.
const SavedMap = Map, { get: mapGet, set: mapSet } = Map.prototype, apply = Reflect.apply, most = Math.max;

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {{ id: string, area: Area, pinned: boolean, x: number, w: number,
 *             content_w: number, content_h: number }} BlockWidth */
/** @typedef {BlockWidth & { y: number, h: number }} Box */
/** @typedef {{ cols: number, viewport_w: number, scroll_w: number, boxes: Box[] }} StressFrame */
/** @typedef {{ code: string, blocks?: string[] }} Finding */
/** @typedef {{ name: string, status: 'pass' | 'fail', frames: (StressFrame & {
 *             frame: string, findings: Finding[] })[] }} StressCase */

const ROW_MIN = 48;
const ROW_GAP = 16;
const CASES = ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image'];

/** Appends repeated text up to the requested addition, with a space at the join. */
function extendText(/** @type {string} */ text, /** @type {number} */ factor) {
  if (factor === 1 || !text) return text;
  const count = Array.from(text).length;
  const extra = Math.ceil(count * factor) - count;
  const repeated = Array.from(`${text} `.repeat(Math.ceil(factor)));
  return `${text} ${repeated.slice(0, extra).join('')}`;
}

/**
 * A fixed-width word-wrap model with two synthetic font sizes. Media reserves a 16:9 slot when present.
 * @param {Block} block @param {string} name @param {number} width @param {number} zoom
 */
function contentSize(block, name, width, zoom) {
  const heading = block.type === 'heading' || typeof block.heading === 'string';
  const media = block.type === 'image' || block.type === 'figure';
  const label = [block.label, block.title, block.name, block.heading, block.text]
    .find((value) => typeof value === 'string' && value.trim()) ?? block.id;
  const body = typeof block.text === 'string' ? block.text : block.content;
  const value = heading ? block.heading ?? block.text ?? label
    : media ? block.caption ?? block.text ?? label : typeof body === 'string' ? body : label;
  const text = String(value).trim();
  const factor = name === 'text+40%' ? 1.4 : name === 'heading-3x' && heading ? 3 : 1;
  const glyph = (heading ? 12 : 8) * zoom;
  const lineHeight = (heading ? 28 : 20) * zoom;
  let line = 0, lines = 0, maxWidth = 0;
  for (const word of extendText(text, factor).split(/\s+/u).filter(Boolean)) {
    const wordWidth = Array.from(word).length * glyph;
    if (line && line + glyph + wordWidth > width) {
      lines++;
      line = 0;
    }
    line = line ? line + glyph + wordWidth : wordWidth;
    maxWidth = Math.max(maxWidth, line);
  }
  const hasImage = media && name !== 'missing-image' && typeof block.src === 'string' && block.src.length > 0;
  return { content_w: hasImage ? Math.max(width, maxWidth) : maxWidth,
    content_h: (lines + Number(line > 0)) * lineHeight + (hasImage ? width * 9 / 16 : 0) };
}

/**
 * Lines include a trailing gap. When a span needs more height, grow the last row it spans and move later lines.
 * Store just the endpoints, so empty intermediate tracks still have their minimum pitch without allocating rows.
 * @param {BlockWidth[]} blocks @param {number} min @param {number} gap
 */
function rowPositions(blocks, min, gap) {
  const tracks = new SavedMap(), positions = new SavedMap();
  /** @type {number[]} */ const lines = [];
  /** The blocks ending at `line`; a new line is kept in ascending order. @param {number} line @returns {any[]} */
  const ending = (line) => {
    let list = apply(mapGet, tracks, [line]);
    if (list !== undefined) return list;
    apply(mapSet, tracks, [line, (list = [])]);
    let at = lines.length;
    for (; at > 0 && lines[at - 1] > line; at--) put(lines, at, lines[at - 1]);
    put(lines, at, line);
    return list;
  };
  for (let i = 0; i < blocks.length; i++) {
    ending(blocks[i].area[0]);
    const list = ending(blocks[i].area[2]);
    put(list, list.length, blocks[i]);
  }
  let previous = 1, y = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], ends = ending(line);
    y += (line - previous) * (min + gap);
    for (let j = 0; j < ends.length; j++) {
      y = most(y, apply(mapGet, positions, [ends[j].area[0]]) + ends[j].content_h + gap);
    }
    apply(mapSet, positions, [line, y]);
    previous = line;
  }
  return (/** @type {number} */ line) => apply(mapGet, positions, [line]);
}

/** @param {Section} section @param {Frame} frame @param {Frame} ref @param {string} name */
function projectFrame(section, frame, ref, name) {
  const { cols } = frame;
  const pinned = isPinned(frame);
  const places = pinned ? frame.places : compactSuggestion(section, ref, cols);
  let tail = Object.values(places).reduce((row, { area }) => Math.max(row, area[2]), 1);
  const zoom = name === 'zoom-200' ? 2 : 1;
  const rtl = name === 'rtl';
  // Zoom sizes are in visual pixels: the viewport stays 320 while content and row metrics double.
  const blocks = section.blocks.map((block) => {
    const place = Object.hasOwn(places, block.id) ? places[block.id] : undefined;
    const logical = place?.area ?? /** @type {Area} */ ([tail, 1, ++tail, cols + 1]);
    const area = rtl ? mirrorArea(logical, cols) : /** @type {Area} */ ([...logical]);
    const edge = (line) => (line - 1) * WIDTH / cols;
    const x = edge(area[1]);
    const w = edge(area[3]) - x;
    return { id: block.id, area, pinned: pinned && !!place, x, w, ...contentSize(block, name, w, zoom) };
  });
  const gap = ROW_GAP * zoom;
  const rows = rowPositions(blocks, ROW_MIN * zoom, gap);
  /** @type {Box[]} */
  const boxes = blocks.map((b) => {
    const y = rows(b.area[0]);
    return { ...b, y, h: rows(b.area[2]) - y - gap };
  });
  let left = 0, right = WIDTH;
  for (const { x, w, content_w } of boxes) {
    left = Math.min(left, rtl ? x + w - Math.max(w, content_w) : x);
    right = Math.max(right, rtl ? x + w : x + Math.max(w, content_w));
  }
  return { cols, viewport_w: WIDTH, scroll_w: right - left, boxes };
}

/**
 * Projects every STRESS-1 case in each authored frame, retaining block order and pin provenance.
 * Grid line overflow goes through the case checker, alongside the resulting pixel overflow.
 * @param {Section | null} section
 * @returns {{ status: 'pass' | 'fail', cases: StressCase[], findings: Finding[] }}
 */
export function runStressSuite(section) {
  if (!Array.isArray(section?.blocks) || !section.blocks.length
    || !section.blocks.every((b) => typeof b?.id === 'string')) {
    return { status: 'fail', cases: [], findings: [{ code: 'incomplete-section' }] };
  }
  const findings = validateSection(section).filter(({ code }) => code !== 'area-width');
  if (findings.length) return { status: 'fail', cases: [], findings };
  // Every frame the section draws, a wide-only section's implied compact frame included (model/place.js).
  const frames = frameNames(section).map((name) => /** @type {[string, Frame]} */ ([name, frameAt(section, name)]));
  const ref = frames.find(([, frame]) => frame.ref)[1];
  /** @type {StressCase[]} */
  const cases = CASES.map((name) => {
    const results = frames.map(([frame, layout]) => {
      const projected = projectFrame(section, layout, ref, name);
      return { frame, ...projected, findings: checkStressFrame(projected) };
    });
    return { name, status: results.some((result) => result.findings.length) ? 'fail' : 'pass', frames: results };
  });
  return { status: cases.some((result) => result.status === 'fail') ? 'fail' : 'pass', cases, findings };
}
