// Project a Web section into terminal cells while retaining the source.
import { isRecord } from '../model/binding.js';
import { isPinned, readingOrder } from '../model/place.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').PlaceLayout} PlaceLayout */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {{ type: 'section', id: string, layout?: PlaceLayout, [key: string]: unknown }} SectionData */
/** @typedef {SectionData & { blocks: Block[] }} WebSection */
/** @typedef {{ cols?: number, frame?: string, readOnly?: boolean }} Options */

const MIN_COLS = 40;
const MIN_PANE_COLS = 24;
const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

const text = (/** @type {unknown} */ value) => typeof value === 'string' ? value : null;
const record = (/** @type {unknown} */ value) => isRecord(value) ? value : {};
const positive = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const validCols = (/** @type {number} */ n) => Number.isInteger(n) && Number.isSafeInteger(n + 1) && n >= MIN_COLS;

/** @param {SectionData} section @param {string} [requested] */
function sourceFrame(section, requested) {
  const frames = section.layout?.mode === 'place' ? section.layout.frames ?? {} : {};
  const ref = Object.keys(frames).find((name) => frames[name]?.ref === true);
  if (requested && Object.hasOwn(frames, requested) && isPinned(frames[requested])) return requested;
  // A derived Web frame has no places of its own. Project the reference tracks directly into cells.
  return ref ?? null;
}

/** @param {Frame | undefined} frame @param {string} id */
function placeFor(frame, id) {
  const places = frame?.places;
  return places && Object.hasOwn(places, id) ? places[id] : undefined;
}

/** @param {Block} block */
function blockTitle(block) {
  const heading = block.type === 'heading' ? [block.heading, block.text, block.content] : [];
  return [...heading, block.title, record(block.slots).title, block.label, block.name, block.caption, block.id]
    .map(text).find((value) => value?.trim()) ?? block.type;
}

/** Keep grapheme clusters intact. Reserve two cells for non-ASCII clusters to allow for wide glyphs. */
function wrapTitle(/** @type {string} */ title, /** @type {number} */ cols) {
  const lines = [''];
  let used = 0;
  for (const { segment } of GRAPHEMES.segment(title)) {
    if (/^[\r\n]+$/.test(segment)) {
      lines.push('');
      used = 0;
      continue;
    }
    const glyph = segment.replace(/[\x00-\x1f\x7f-\x9f]/g, (control) =>
      control === '\t' ? '    ' : '\\x' + control.charCodeAt(0).toString(16).padStart(2, '0'));
    const cells = /^[ -~]+$/.test(glyph) ? glyph.length : 2;
    if (used + cells > cols) {
      lines.push('');
      used = 0;
    }
    lines[lines.length - 1] += glyph;
    used += cells;
  }
  return lines;
}

/** @param {unknown} value @returns {[number, number] | null} */
function focalPoint(value) {
  if (Array.isArray(value) && value.length === 2 && [...value].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) {
    return [value[0], value[1]];
  }
  return null;
}

/** @param {Block} block @param {unknown} frameFocal */
function mediaFallback(block, frameFocal) {
  if (!MEDIA.has(block.type) && block.binding?.mode !== 'media') return null;
  const content = record(block.content);
  const child = record(block.child);
  const media = [block, content, child];
  const dimensions = media.find(({ width, height }) => positive(width) && positive(height));
  const aspect = block.aspectRatio ?? block.aspect ?? content.aspectRatio ?? child.aspectRatio;
  const crop = block.crop ?? content.crop ?? child.crop ?? null;
  return {
    kind: 'media',
    mediaType: text(child.type) ?? text(content.type) ?? block.type,
    src: text(block.src) ?? text(content.src) ?? text(child.src) ?? text(block.content),
    alt: text(block.alt) ?? text(content.alt) ?? text(child.alt),
    caption: block.caption ?? content.caption ?? child.caption ?? null,
    aspect: aspect ?? (dimensions ? { width: dimensions.width, height: dimensions.height } : null),
    crop: { fit: text(block.fit) ?? text(content.fit) ?? text(child.fit), value: crop },
    focal: focalPoint(frameFocal) ?? focalPoint(block.focal ?? record(crop).focal ?? content.focal ?? child.focal),
  };
}

/** @param {Block} block @param {unknown} focal @param {boolean} readOnly */
function describe(block, focal, readOnly) {
  const binding = block.binding ?? null;
  const fieldKey = binding?.field ?? null;
  const token = text(record(binding).token);
  const writable = !readOnly && block.readOnly !== true;
  const editable = writable && block.editable !== false;
  return {
    title: blockTitle(block),
    binding: structuredClone(binding),
    fieldKey,
    fieldToken: token ?? (fieldKey && !fieldKey.startsWith('doc.') ? `doc.${fieldKey}` : fieldKey),
    bindingMode: binding?.mode ?? null,
    editable,
    capabilities: { move: writable, resize: writable, edit: editable, bind: editable && block.bindable !== false },
    fallback: structuredClone(mediaFallback(block, focal)),
  };
}

/** @param {unknown} value @param {number} cols @returns {value is Area} */
function validArea(value, cols) {
  return Array.isArray(value) && value.length === 4 && value.every((v) => Number.isSafeInteger(v) && v >= 1)
    && value[0] < value[2] && value[1] < value[3] && value[3] <= cols + 1;
}

/** @param {Area} a @param {Area} b */
function intersectsColumns(a, b) {
  return a[1] < b[3] && b[1] < a[3];
}

/** @param {Area} a @param {Area} b */
function compareStart(a, b) {
  return a[0] - b[0] || a[1] - b[1];
}

/** @typedef {{ id: string, area: Area }} Region */
/** @typedef {Region & ReturnType<typeof describe> & { type: string, block: Block, titleLines: string[] }} TuiNode */

/** Tab order is top to bottom, then left to right. Every block remains navigable in a read-only surface.
 * @param {readonly Region[]} nodes @returns {string[]}
 */
export function computeTuiFocusOrder(nodes) {
  return nodes.toSorted((a, b) => compareStart(a.area, b.area)).map(({ id }) => id);
}

/**
 * Use the model's one-based, end-exclusive grid lines, with one terminal cell per projected track.
 * Pass the Web blocks with their current values, including any resolved Document Field content.
 * @param {WebSection} section @param {Options} [options]
 */
export function transformWebToTui(section, { cols = 80, frame: requested, readOnly = false } = {}) {
  if (!validCols(cols)) throw new RangeError('terminal cols must be an integer >= 40');
  const order = readingOrder(section);
  if (order.some((id) => typeof id !== 'string' || !id.trim()) || new Set(order).size !== order.length)
    throw new TypeError('terminal blocks need unique, non-empty ids');
  const { blocks, ...source } = structuredClone(section);
  const frame = sourceFrame(source, requested);
  const web = source.layout?.frames?.[frame];
  const locked = readOnly || source.readOnly === true;
  /** @type {TuiNode[]} */ const nodes = [];
  let bottom = 1;
  let floor = 1;
  for (const block of blocks) {
    const place = placeFor(web, block.id);
    const meta = describe(block, place?.focal, locked);
    const area = cellArea(place?.area, web?.cols, cols);
    if (area) {
      const prev = nodes.at(-1)?.area;
      area[0] = Math.max(area[0], floor);
      if (prev && compareStart(area, prev) <= 0) area[0] = prev[0] + 1;
      for (const node of nodes) if (intersectsColumns(area, node.area)) area[0] = Math.max(area[0], node.area[2]);
    }
    /** @type {Area} */ const box = area ?? [bottom, 1, bottom + 1, cols + 1];
    const titleLines = wrapTitle(meta.title, box[3] - box[1]);
    const webRows = area ? place.area[2] - place.area[0] : 1;
    box[2] = box[0] + Math.max(webRows, titleLines.length);
    if (!Number.isSafeInteger(box[2])) throw new RangeError('terminal rows exceed the grid line range');
    bottom = Math.max(bottom, box[2]);
    if (!area) floor = bottom;
    nodes.push({ id: block.id, type: block.type, block, area: box, ...meta, titleLines });
  }
  return { surface: 'tui', cols, rows: bottom - 1, frame, readOnly: locked, source,
    readingOrder: order, nodes, focusOrder: computeTuiFocusOrder(nodes) };
}

/** @param {Area | undefined} area @param {number | undefined} tracks @param {number} cols */
function cellArea(area, tracks, cols) {
  if (!Number.isSafeInteger(tracks) || tracks < 1 || !validArea(area, tracks)) return null;
  const column = (/** @type {number} */ line) => 1 + Math.round((line - 1) / tracks * cols);
  const left = column(area[1]);
  const right = column(area[3]);
  return right - left >= MIN_PANE_COLS ? /** @type {Area} */ ([area[0], left, area[2], right]) : null;
}

/** Equality for stored IR data, including objects whose keys have been reordered in transit. */
function sameData(/** @type {unknown} */ a, /** @type {unknown} */ b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

/**
 * Verify bounds, pane separation, reading order and metadata.
 * @param {ReturnType<typeof transformWebToTui>} surface @returns {Finding[]}
 */
export function verifyTuiSurfaceIntegrity(surface) {
  if (surface?.surface !== 'tui' || !validCols(surface.cols)
    || !Array.isArray(surface.nodes) || !surface.source || typeof surface.readOnly !== 'boolean') {
    return [{ code: 'surface', path: '', message: 'expected a terminal surface with a source and integer columns' }];
  }
  /** @type {Finding[]} */ const findings = [];
  const add = (code, path, message) => findings.push({ code, path, message });
  const { cols, rows, nodes, source, frame, readOnly } = surface;
  if (frame !== sourceFrame(source, frame)) add('frame', 'frame', 'expected a source frame');
  const web = source.layout?.frames?.[frame];
  const seen = new Set();
  const placed = [];
  for (const [index, node] of nodes.entries()) {
    const path = `nodes[${index}]`;
    if (!node?.block || typeof node.id !== 'string' || !node.id.trim() || seen.has(node.id)
      || node.id !== node.block.id || node.type !== node.block.type) {
      add('block', path, 'each pane needs a unique id and its source block');
      continue;
    }
    seen.add(node.id);
    const expected = describe(node.block, placeFor(web, node.id)?.focal, readOnly);
    for (const [key, value] of Object.entries(expected)) {
      if (!sameData(node[key], value)) add('metadata', `${path}.${key}`, 'does not match the source block');
    }
    const { area } = node;
    if (!validArea(area, cols) || area[3] - area[1] < MIN_PANE_COLS) {
      add('area', `${path}.area`, 'pane bounds must fit the terminal and its minimum pane width');
      continue;
    }
    const lines = wrapTitle(expected.title, area[3] - area[1]);
    if (lines.length > area[2] - area[0] || !sameData(lines, node.titleLines)) {
      add('title', `${path}.titleLines`, 'the pane must fit the complete wrapped title');
    }
    if (placed.some((prior) => intersectsColumns(prior.area, area) && prior.area[0] < area[2]
      && area[0] < prior.area[2])) add('overlap', `${path}.area`, 'panes cannot share cells');
    placed.push(node);
  }
  const extent = placed.reduce((last, { area }) => Math.max(last, area[2] - 1), 0);
  if (rows !== extent) add('rows', 'rows', 'expected the last occupied cell row');
  const visual = computeTuiFocusOrder(placed);
  if (!sameData(surface.readingOrder, [...seen]) || !sameData(surface.readingOrder, visual))
    add('reading-order', 'readingOrder', 'source and visual reading order must agree');
  if (!sameData(surface.focusOrder, visual)) add('focus-order', 'focusOrder', 'Tab order must follow the panes');
  return findings;
}
