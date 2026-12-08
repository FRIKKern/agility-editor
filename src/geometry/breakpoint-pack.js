import { validateSection } from '../model/place.js';
import { areaToRect, gridSnapshot, selectFrame } from './breakpoints.js';
import { readingOrder as visualReadingOrder } from './derive.js';
import { computeSurfaceGrid } from './surface-grid.js';
import { measureTextBlock } from './text-fit.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Finding & { viewportId: string, blockId?: string, delta?: number }} Issue */
/** @typedef {import('./surface-grid.js').Bounds} Bounds */
/** @typedef {import('./surface-grid.js').Insets} Insets */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {{ id: string, surface: Surface, width: number, height?: number }} Tier1Viewport */
/** @typedef {{ surface: Surface | 'mail', width: number, height?: number, insets?: Readonly<Insets> }} Viewport */

/** @type {readonly Readonly<Tier1Viewport>[]} */
export const TIER1_VIEWPORTS = Object.freeze([
  { id: 'web-1280', surface: 'web', width: 1280, height: 800 },
  { id: 'web-768', surface: 'web', width: 768, height: 700 },
  { id: 'web-360', surface: 'web', width: 360, height: 640 },
  { id: 'email-600', surface: 'email', width: 600 },
  { id: 'email-375', surface: 'email', width: 375 },
  { id: 'tui-160x48', surface: 'tui', width: 160, height: 48 },
  { id: 'tui-100x32', surface: 'tui', width: 100, height: 32 },
  { id: 'tui-80x24', surface: 'tui', width: 80, height: 24 },
].map((viewport) => Object.freeze(/** @type {Tier1Viewport} */ (viewport))));

export const ASPECT_KINSHIP = Object.freeze({
  wide: Object.freeze(['web-1280', 'tui-160x48']),
  sheet: Object.freeze(['email-600', 'web-768']),
  compact: Object.freeze(['web-360', 'email-375', 'tui-80x24']),
});

const ROW_HEIGHTS = new Map([['token:row.s', 32], ['token:row.m', 48], ['token:row.l', 64]]);
const INTERACTIVE = new Set(['action', 'button', 'link']);
const EPSILON = 1e-7; // Fractional track boundaries in pixels.

/** @param {Section} section */
function referenceFrame(section) {
  if (!Array.isArray(section?.blocks) || !section.blocks.length) throw new TypeError('expected section blocks');
  const ids = new Set();
  for (const block of section.blocks) {
    if (typeof block?.id !== 'string' || !block.id.trim() || ids.has(block.id)) {
      throw new TypeError('blocks need unique, nonempty ids');
    }
    ids.add(block.id);
  }
  const [finding] = validateSection(section);
  if (finding) throw new TypeError(`${finding.path}: ${finding.message}`);
  return Object.values(section.layout.frames).find(({ ref }) => ref);
}

/** @param {Readonly<Viewport>} viewport */
function resolveViewport({ surface: requested, width, height, insets }) {
  const surface = requested === 'mail' ? 'email' : requested;
  const canonical = TIER1_VIEWPORTS.find((item) => item.surface === surface && item.width === width);
  if (!canonical || (surface === 'tui' && height !== undefined && height !== canonical.height)) {
    throw new RangeError('expected a Tier-1 viewport');
  }
  const viewport = { ...canonical, ...(height === undefined ? {} : { height }) };
  const grid = computeSurfaceGrid({ surface: surface === 'email' ? 'mail' : surface,
    width, height: viewport.height, insets });
  return { viewport, grid };
}

/** @param {Block} block */
function textFields(block) {
  return { type: block.type, heading: block.heading,
    text: [block.text, block.content, block.caption, block.alt, block.label].find((s) => typeof s === 'string') };
}

/** @param {Section} section @param {ReturnType<typeof referenceFrame>} reference
 * @param {Readonly<Viewport>} request */
function packFrame(section, reference, request) {
  const { viewport, grid } = resolveViewport(request);
  const wide = ASPECT_KINSHIP.wide.includes(viewport.id);
  const compact = ASPECT_KINSHIP.compact.includes(viewport.id);
  const preferred = viewport.surface === 'web' ? selectFrame(viewport.width) : compact ? 'compact' : 'wide';
  const source = section.layout.frames[preferred];
  const frame = source?.places ? source : reference;
  const bounds = viewport.id === 'web-768'
    ? computeSurfaceGrid({ surface: 'mail', width: viewport.width, height: viewport.height, insets: request.insets })
      .sheet : grid.sheet ?? grid.safeArea;
  const { cols, minTouchSize } = grid;
  const tui = viewport.surface === 'tui';
  const rowHeight = tui ? 1 : ROW_HEIGHTS.get(section.layout.grid.row) ?? 48;
  const tracks = gridSnapshot({ width: bounds.width, cols, rowHeight, left: bounds.x });
  const places = new Map(Object.entries(frame.places ?? {}));
  const edge = (/** @type {number} */ line) => Math.round((line - 1) / frame.cols * cols) + 1;
  let nextRow = 1;
  if (wide) for (const { area } of places.values()) nextRow = Math.max(nextRow, area[2]);
  const plans = section.blocks.map((block) => {
    const place = places.get(block.id);
    const [top, start, bottom, end] = place?.area ?? [1, 1, 2, frame.cols + 1];
    const keepPosition = wide && place !== undefined;
    const rowStart = keepPosition ? top : nextRow;
    const rowEnd = keepPosition ? bottom : (nextRow += bottom - top);
    if (!Number.isSafeInteger(rowEnd)) throw new RangeError('block rows exceed the grid line range');
    const colStart = keepPosition ? Math.min(cols, edge(start)) : 1;
    const targetEnd = keepPosition ? edge(end) : cols + 1;
    /** @type {Area} */ const area = [rowStart, colStart, rowEnd, Math.max(colStart + 1, targetEnd)];
    const { x, width } = areaToRect(tracks, area);
    const measured = measureTextBlock(textFields(block), { surface: tui ? 'tui' : 'web', width });
    const touch = INTERACTIVE.has(block.type) ? minTouchSize ?? 0 : 0;
    return { id: block.id, area, x, width, collapsedSpan: keepPosition && edge(start) === targetEnd,
      requiredWidth: measured.maxTokenWidth, requiredHeight: Math.max(measured.requiredHeight, touch), touch,
      ...(place?.focal && { focal: /** @type {[number, number]} */ ([...place.focal]) }),
      ...(place?.z !== undefined && { z: place.z }) };
  });

  // Extend the final track of a span to fit its content, moving subsequent lines together.
  /** @type {Map<number, typeof plans>} */ const lines = new Map();
  for (const plan of plans) {
    const [start, , end] = plan.area;
    if (!lines.has(start)) lines.set(start, []);
    if (!lines.has(end)) lines.set(end, []);
    lines.get(end).push(plan);
  }
  /** @type {Map<number, number>} */ const offsets = new Map();
  let previous = 1, y = bounds.y;
  for (const line of [...lines.keys()].sort((a, b) => a - b)) {
    y += (line - previous) * rowHeight;
    for (const { area, requiredHeight } of lines.get(line)) y = Math.max(y, offsets.get(area[0]) + requiredHeight);
    if (y > Number.MAX_SAFE_INTEGER) throw new RangeError('block rows exceed the coordinate range');
    offsets.set(line, y);
    previous = line;
  }

  const boxes = plans.map((plan) => {
    const y = offsets.get(plan.area[0]);
    return { ...plan, y, height: offsets.get(plan.area[2]) - y };
  });
  const issues = frameIssues(viewport.id, bounds, boxes);
  return { viewport, bounds, cols, unit: grid.unit, boxes, contentHeight: y - bounds.y,
    readingOrder: boxes.map(({ id }) => id), issues, ok: issues.length === 0 };
}

/** @typedef {ReturnType<typeof packFrame>} PackedFrame */

/** @param {string} viewportId @param {Bounds} bounds @param {readonly PackedFrame['boxes'][number][]} boxes */
function frameIssues(viewportId, bounds, boxes) {
  /** @type {Issue[]} */ const issues = [];
  for (const [index, box] of boxes.entries()) {
    const add = (code, message, delta) => issues.push({ code, message, delta, viewportId,
      blockId: box.id, path: `boxes[${index}]` });
    const right = box.x + Math.max(box.width, box.requiredWidth);
    const overflow = Math.max(bounds.x - box.x, right - (bounds.x + bounds.width), box.requiredWidth - box.width);
    if (overflow > EPSILON) add('horizontal-overflow', 'box or text exceeds its horizontal bounds', overflow);
    const minWidth = Math.max(box.touch, Math.min(bounds.width, box.requiredWidth));
    if (box.collapsedSpan || box.width <= EPSILON || box.width + EPSILON < minWidth) {
      add('column-starvation', 'allocated tracks are too narrow', Math.max(0, minWidth - box.width));
    }
    const spill = Math.max(bounds.y - box.y, box.requiredHeight - box.height,
      bounds.height === null ? 0 : box.y + box.height - (bounds.y + bounds.height));
    if (spill > EPSILON) add('vertical-spill', 'box or text exceeds its vertical bounds', spill);
  }
  return issues;
}

/** @param {PackedFrame['boxes'][number]} box @returns {[string, Area]} */
const placed = (box) => [box.id, [box.y, box.x, box.y + box.height, box.x + box.width]];

/** @param {Area} a @param {Area} b */
function relation(a, b) {
  if (a[2] <= b[0] + EPSILON) return 'above';
  if (b[2] <= a[0] + EPSILON) return 'below';
  if (a[3] <= b[1] + EPSILON) return 'left';
  if (b[3] <= a[1] + EPSILON) return 'right';
  return 'overlap';
}

/** @param {PackedFrame} reference @param {PackedFrame} peer @param {string} group */
function sameStructure(reference, peer, group) {
  if (reference.boxes.length !== peer.boxes.length || reference.boxes.some(({ id }, i) => id !== peer.boxes[i].id)) {
    return false;
  }
  const slack = group === 'wide' ? 1 / reference.cols + 1 / peer.cols : 0;
  if (reference.boxes.some(({ width }, i) =>
    Math.abs(width / reference.bounds.width - peer.boxes[i].width / peer.bounds.width) > slack + EPSILON)) return false;
  const first = reference.boxes.map(placed), second = peer.boxes.map(placed);
  const visual = visualReadingOrder(second);
  if (visualReadingOrder(first).some(([id], i) => id !== visual[i][0])) return false;
  for (let i = 0; i < first.length; i++) {
    for (let j = i + 1; j < first.length; j++) {
      if (relation(first[i][1], first[j][1]) !== relation(second[i][1], second[j][1])) return false;
    }
  }
  return true;
}

/** Compare block order, width shares and pairwise placement among the named kin.
 * @param {readonly PackedFrame[]} frames */
export function evaluateKinship(frames) {
  const byId = new Map(frames.map((frame) => [frame.viewport.id, frame]));
  return Object.entries(ASPECT_KINSHIP).map(([id, members]) => {
    const reference = byId.get(members[0]);
    /** @type {Issue[]} */ const issues = [];
    for (const viewportId of members) {
      const frame = byId.get(viewportId);
      const path = `kinship.${id}.${viewportId}`;
      if (!frame) issues.push({ code: 'missing-viewport', path, viewportId, message: 'kinship needs this viewport' });
      else {
        issues.push(...frameIssues(viewportId, frame.bounds, frame.boxes));
        if (reference && frame !== reference && !sameStructure(reference, frame, id)) {
          issues.push({ code: 'kinship-divergence', path, viewportId,
            message: `block order, width or placement differs from ${reference.viewport.id}` });
        }
      }
    }
    return { id, members: [...members], issues, ok: issues.length === 0 };
  });
}

/** Pack a canonical Tier-1 width. Web and Email can supply a height budget. Email defaults to continuous flow.
 * @param {Section} section @param {Readonly<Viewport>} viewport */
export function packBreakpoint(section, viewport) {
  return packFrame(section, referenceFrame(section), viewport);
}

/** Pack the Stage 1 checkpoint and evaluate all aspect-ratio kinship groups.
 * The middle TUI viewport has its own fit checks.
 * @param {Section} section */
export function packBreakpoints(section) {
  const reference = referenceFrame(section);
  const frames = TIER1_VIEWPORTS.map((viewport) => packFrame(section, reference, viewport));
  const kinship = evaluateKinship(frames);
  const members = new Set(kinship.flatMap((group) => group.members));
  const issues = [...kinship.flatMap((group) => group.issues),
    ...frames.filter(({ viewport }) => !members.has(viewport.id)).flatMap((frame) => frame.issues)];
  return { stage: 1, frames, kinship, issues, ok: issues.length === 0 };
}
