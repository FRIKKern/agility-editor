// STRESS-1 preflight for seam 1. The projection uses equal content columns, synthetic text and media sizes,
// and minimum row tracks. The judge's browser measurements are the page proof.
import { frameAt, frameNames, isPinned, validateSection } from '../model/place.js';
import { compactSuggestion } from './compact-policy.js';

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

const WIDTH = 320;
const ROW_MIN = 48;
const ROW_GAP = 16;
const EPSILON = 1e-7; // Arithmetic rounding at fractional track boundaries.
const CASES = ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image'];

// Frame input is own data, read once: no getter, iterator or prototype supplies it, a throwing proxy reads as none,
// and built-ins are taken at load.
const { getOwnPropertyDescriptor: describe, defineProperty: define, hasOwn } = Object;
const { isFinite, isInteger } = Number, { min: least, max: most } = Math, isArray = Array.isArray;
const FIELDS = ['id', 'x', 'y', 'w', 'h', 'content_w', 'content_h', 'pinned'];

/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
const put = (target, key, value) => define(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));

/** Own data at `key`, else undefined. @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key, enumerable = true) {
  try {
    const entry = describe(value, key);
    return entry !== undefined && hasOwn(entry, 'value') && (!enumerable || entry.enumerable === true)
      ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A list's own length from 0 to 2^32 - 1, else -1. @param {unknown} list */
function lengthOf(list) {
  try {
    const length = isArray(list) ? own(list, 'length', false) : -1;
    return isInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  } catch {
    return -1;
  }
}

/** Mirrors the two column lines around the centre of the frame, keeping rows and spans. */
export function mirrorArea(/** @type {Area} */ area, /** @type {number} */ cols) {
  return /** @type {Area} */ ([own(area, 0), cols + 2 - own(area, 3), own(area, 2), cols + 2 - own(area, 1)]);
}

/** A box's own fields, or null. @param {unknown} box */
function readBox(box) {
  if (box === null || (typeof box !== 'object' && typeof box !== 'function')) return null;
  /** @type {Record<string, any>} */ const b = { __proto__: null };
  for (let i = 0; i < FIELDS.length; i++) b[FIELDS[i]] = own(box, FIELDS[i]);
  const area = own(box, 'area'), four = lengthOf(area) === 4;
  const lines = [];
  for (let i = 0; four && i < 4; i++) put(lines, i, own(area, i));
  b.area = four ? lines : null;
  return b;
}

/** @param {Record<string, any>} a @param {Record<string, any>} b */
const overlaps = (a, b) => least(a.x + a.w, b.x + b.w) - most(a.x, b.x) > EPSILON
  && least(a.y + a.h, b.y + b.h) - most(a.y, b.y) > EPSILON;

/** @param {Record<string, any> | null} b */
function complete(b) {
  if (b === null || typeof b.id !== 'string' || b.area === null) return false;
  const area = b.area, sizes = [b.x, b.y, b.w, b.h, b.content_w, b.content_h];
  for (let i = 0; i < 4; i++) if (!isInteger(area[i])) return false;
  for (let i = 0; i < 6; i++) if (!isFinite(sizes[i])) return false;
  return area[0] >= 1 && area[0] < area[2] && area[1] < area[3] && least(b.w, b.h, b.content_w, b.content_h) >= 0;
}

/** Checks a projected or supplied frame. A pair may overlap when both places were explicitly pinned.
 * @param {StressFrame} frame @returns {Finding[]} */
export function checkStressFrame(frame) {
  const cols = own(frame, 'cols'), viewport_w = own(frame, 'viewport_w'), scroll_w = own(frame, 'scroll_w');
  const list = own(frame, 'boxes'), length = lengthOf(list);
  if (!isInteger(cols) || cols < 1 || viewport_w !== WIDTH || !isFinite(scroll_w) || scroll_w < 0 || length < 1) {
    return [{ code: 'incomplete-frame' }];
  }
  /** @type {Finding[]} */ const findings = [];
  const add = (/** @type {Finding} */ finding) => put(findings, findings.length, finding);
  if (scroll_w - viewport_w > EPSILON) add({ code: 'horizontal-scroll' });
  // A box at two indexes is read once.
  /** @type {unknown[]} */ const raw = [];
  /** @type {any[]} */ const boxes = [];
  for (let i = 0; i < length; i++) {
    put(raw, i, own(list, i));
    let k = 0;
    while (k < i && raw[k] !== raw[i]) k++;
    put(boxes, i, k < i ? boxes[k] : readBox(raw[i]));
  }
  for (let i = 0; i < length; i++) {
    const b = boxes[i];
    if (!complete(b)) {
      add({ code: 'incomplete-box', blocks: [b === null ? undefined : b.id] });
      continue;
    }
    const area = b.area;
    if (b.content_w - b.w > EPSILON || b.content_h - b.h > EPSILON) add({ code: 'clipped-box', blocks: [b.id] });
    if (area[1] < 1 || area[3] > cols + 1 || b.x < -EPSILON || b.x + b.w - viewport_w > EPSILON) {
      add({ code: 'horizontal-overflow', blocks: [b.id] });
    }
    for (let j = i + 1; j < length; j++) {
      const other = boxes[j];
      if (other !== null && !(b.pinned === true && other.pinned === true) && overlaps(b, other)) {
        add({ code: 'unpinned-overlap', blocks: [b.id, other.id] });
      }
    }
  }
  return findings;
}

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
  /** @type {Map<number, BlockWidth[]>} */
  const tracks = new Map();
  for (const block of blocks) {
    const [start, , end] = block.area;
    if (!tracks.has(start)) tracks.set(start, []);
    if (!tracks.has(end)) tracks.set(end, []);
    tracks.get(end).push(block);
  }
  /** @type {Map<number, number>} */
  const positions = new Map();
  let previous = 1, y = 0;
  for (const line of [...tracks.keys()].sort((a, b) => a - b)) {
    y += (line - previous) * (min + gap);
    for (const block of tracks.get(line)) {
      y = Math.max(y, positions.get(block.area[0]) + block.content_h + gap);
    }
    positions.set(line, y);
    previous = line;
  }
  return positions;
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
    const y = rows.get(b.area[0]);
    return { ...b, y, h: rows.get(b.area[2]) - y - gap };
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
