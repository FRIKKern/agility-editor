import { normalizeSurfaceId, TIER1_SURFACES } from '../model/surface-id.js';
import { computeCoverCrop } from './focal.js';
import { measureTextBlock } from './text-fit.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('./focal.js').Focal} Focal */
/** @typedef {import('./focal.js').Crop} Crop */
/** @typedef {Readonly<{ x: number, y: number, width: number, height: number }>} Rect */
/** @typedef {Readonly<Rect & { lineCount: number, lineHeight: number, textBox: Rect }>} TextBox */
/** @typedef {Readonly<Rect & { fit: 'cover' | 'contain', crop: Readonly<Crop> }>} MediaBox */
/** @typedef {Readonly<import('../model/types.js').Finding & { delta?: number }>} Finding */
/** @typedef {(code: string, path: string, message: string, delta?: number) => void} AddFinding */

const TEXT_SLOTS = /** @type {const} */ (['badge', 'heading', 'meta', 'body', 'cta']);
/** @typedef {(typeof TEXT_SLOTS)[number]} TextSlot */

const TOUCH_SIZE = 44;
const MAX_SPAN = Math.floor(Number.MAX_SAFE_INTEGER / 2);

/** @param {unknown} value @param {string} path @returns {object} */
function record(value, path) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) return value;
  }
  throw new TypeError(`${path} must be a plain object`);
}

/** @param {object} value @param {string | number} key @param {string} [path] @returns {unknown} */
function ownData(value, key, path = String(key)) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor) return undefined;
  if (!Object.hasOwn(descriptor, 'value')) throw new TypeError(`${path} must be an own data field`);
  return descriptor.value;
}

/** @param {unknown} value @param {string} path @param {boolean} [cells] */
function size(value, path, cells = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_SPAN
    || (cells && !Number.isSafeInteger(value))) {
    throw new RangeError(`invalid size for ${path}`);
  }
  return value;
}

/** @param {Surface} surface @param {unknown} viewport */
function viewportWidth(surface, viewport) {
  const { viewports } = TIER1_SURFACES[surface];
  if (viewport === undefined) return viewports[0].width;
  const id = surface === 'web' && viewport === 'desktop' ? 'wide'
    : surface === 'web' && viewport === 'mobile' ? 'compact' : viewport;
  const preset = viewports.find((entry) => entry.id === id);
  if (!preset) throw new RangeError('unsupported card viewport');
  return surface === 'email' && id === 'mobile' ? 320 : preset.width;
}

/** @param {unknown} value @param {number} length @param {string} path */
function coordinates(value, length, path) {
  if (!Array.isArray(value)) throw new TypeError(`${path} must be a coordinate tuple`);
  const proto = Object.getPrototypeOf(value);
  if ((proto !== Array.prototype && proto !== null) || ownData(value, 'length', path) !== length) {
    throw new TypeError(`${path} must be a coordinate tuple of length ${length}`);
  }
  /** @type {number[]} */ const result = [];
  for (let index = 0; index < length; index++) {
    const coordinate = ownData(value, index, `${path}[${index}]`);
    if (typeof coordinate !== 'number' || !Number.isFinite(coordinate) || coordinate < 0 || coordinate > 1) {
      throw new RangeError(`${path}[${index}] must be a normalized coordinate`);
    }
    result.push(coordinate);
  }
  return result;
}

/** @param {number} start @param {number} end @param {number} low @param {number} high */
function shiftCrop(start, end, low, high) {
  if (start <= low && high <= end) return [start, end];
  const span = end - start;
  if (high - low > span + 4 * Number.EPSILON) return;
  const shifted = Math.max(0, Math.min(start, low), high - span);
  return [Math.min(shifted, low), Math.min(1, Math.max(high, shifted + span))];
}

/** @param {Crop} crop @param {Focal} focal @param {number[]} safe @returns {Crop | undefined} */
function keepSafeArea(crop, [x, y], [left, top, right, bottom]) {
  const inline = shiftCrop(crop[0], crop[2], Math.min(left, x), Math.max(right, x));
  const block = shiftCrop(crop[1], crop[3], Math.min(top, y), Math.max(bottom, y));
  if (inline && block) return [inline[0], block[0], inline[1], block[1]];
}

/**
 * @param {unknown} value @param {Omit<Rect, 'height'>} box @param {boolean} cells @param {AddFinding} add
 * @returns {MediaBox | undefined}
 */
function fitMedia(value, box, cells, add) {
  const media = record(value, 'media');
  const width = size(ownData(media, 'width'), 'media.width');
  const height = size(ownData(media, 'height'), 'media.height');
  const ratio = ownData(media, 'aspectRatio');
  if (ratio !== undefined && (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0)) {
    throw new RangeError('media.aspectRatio must be positive and finite');
  }
  const requestedFit = ownData(media, 'fit');
  const fit = requestedFit === undefined ? 'cover' : requestedFit;
  if (fit !== 'cover' && fit !== 'contain') throw new RangeError('media.fit must be cover or contain');
  const area = ownData(media, 'safeArea');
  const safe = area === undefined ? undefined : coordinates(area, 4, 'media.safeArea');
  if (safe && (safe[0] >= safe[2] || safe[1] >= safe[3])) throw new RangeError('media.safeArea needs positive area');
  const point = ownData(media, 'focal');
  const center = safe ? [(safe[0] + safe[2]) / 2, (safe[1] + safe[3]) / 2] : [0.5, 0.5];
  const focal = /** @type {Focal} */ (point === undefined ? center : coordinates(point, 2, 'media.focal'));

  const ideal = box.width / (/** @type {number | undefined} */ (ratio) ?? (width / height));
  const span = cells ? Math.max(1, Math.round(ideal)) : ideal;
  if (span > MAX_SPAN || box.y + span <= box.y) {
    add('media-size', 'media', 'the aspect ratio needs an unrepresentable height');
    return;
  }
  /** @type {Crop} */ let crop = [0, 0, 1, 1];
  /** @type {MediaBox['fit']} */ let resolvedFit = fit;
  if (fit === 'cover') {
    const cover = computeCoverCrop(width, height, box.width, span, focal);
    const retained = safe ? keepSafeArea(cover, focal, safe) : cover;
    if (retained && retained[0] < retained[2] && retained[1] < retained[3]) crop = retained;
    else {
      resolvedFit = 'contain';
      add('media-safe-crop', safe ? 'media.safeArea' : 'media', 'cover cannot retain the required source area');
    }
  }
  return Object.freeze({ ...box, height: span, fit: resolvedFit, crop: Object.freeze(crop) });
}

/** @param {object} slots @param {TextSlot} name */
function readText(slots, name) {
  let value = ownData(slots, name);
  if (value === undefined && name === 'heading') value = ownData(slots, 'title');
  if (value === undefined && name === 'cta') value = ownData(slots, 'action');
  if (value === undefined) return;
  if (name === 'cta' && typeof value !== 'string') {
    value = ownData(record(value, 'cta'), 'label');
  }
  if (typeof value !== 'string') throw new TypeError(`${name} needs a text string`);
  if (value.trim()) return value;
}

/** @param {string} text @param {TextSlot} type @param {number} width @param {boolean} cells */
function measure(text, type, width, cells) {
  // Supply own data even for unused fields the measurer reads.
  return measureTextBlock({ type, heading: undefined, text, content: undefined },
    { width, surface: cells ? 'tui' : 'web', zoom: 1, copyScale: 1 });
}

/**
 * Fit a card slot record. Text slots take strings, with `title` and `action` aliases for `heading` and `cta`.
 * An action can supply a `label`. Media takes natural `width` and `height`, optional frame `aspectRatio`,
 * `fit`, `focal` [x, y], and `safeArea` [left, top, right, bottom]. Cover keeps the focal point and safe area
 * where possible, then falls back to contain. Source coordinates are normalized. TUI rounds to whole rows.
 *
 * Options are `surface` (default Web), `viewport`, `width`, and `maxHeight`. Email defaults to 600px/320px.
 * CTA bounds are the hit area. `textBox` has pitch `lineHeight`. `maxHeight` reports overflow without resizing.
 * @param {unknown} input @param {unknown} [options]
 */
export function computeCardLayout(input, options = {}) {
  const card = record(input, 'card');
  const opts = record(options, 'options');
  const surfaceValue = ownData(opts, 'surface');
  const surface = normalizeSurfaceId(surfaceValue === undefined ? 'web' : surfaceValue);
  const cells = surface === 'tui';
  const preset = viewportWidth(surface, ownData(opts, 'viewport'));
  const customWidth = ownData(opts, 'width');
  const available = customWidth === undefined ? preset : size(customWidth, 'options.width', cells);
  const width = surface === 'email' ? Math.min(available, viewportWidth('email', 'desktop')) : available;
  const budget = ownData(opts, 'maxHeight');
  const maxHeight = budget === undefined ? Infinity : budget === 0 ? 0 : size(budget, 'options.maxHeight', cells);
  const baselineStep = cells ? 1 : 4;
  const padding = cells ? 1 : 16;
  const gap = cells ? 1 : 8;
  const textSlots = [];
  let minimumWidth = 1;
  for (const name of TEXT_SLOTS) {
    const text = readText(card, name);
    if (!text) continue;
    const measured = measure(text, name, width, cells);
    if (!measured.lineCount) continue;
    textSlots.push({ name, text, measured });
    minimumWidth = Math.max(minimumWidth, measured.maxTokenWidth, name === 'cta' && !cells ? TOUCH_SIZE : 0);
  }
  const x = Math.max(0, Math.min(padding, Math.floor((width - minimumWidth) / 2)));
  const innerWidth = width - 2 * x;
  /** @type {Partial<Record<TextSlot, TextBox>> & { media?: MediaBox }} */ const slots = Object.create(null);
  /** @type {Finding[]} */ const findings = [];
  /** @type {AddFinding} */
  const add = (code, path, message, delta) => {
    findings.push(Object.freeze(delta === undefined ? { code, path, message } : { code, path, message, delta }));
  };
  let bottom = 0;
  const nextY = () => bottom === 0 ? padding : Math.ceil((bottom + gap) / baselineStep) * baselineStep;

  const media = ownData(card, 'media');
  if (media !== undefined) {
    const box = fitMedia(media, { x, y: nextY(), width: innerWidth }, cells, add);
    if (box) {
      slots.media = box;
      bottom = box.y + box.height;
    }
  }
  for (const { name, text, measured } of textSlots) {
    const cta = name === 'cta';
    const touch = cta && !cells ? TOUCH_SIZE : 0;
    const room = Math.max(0, Math.floor((innerWidth - measured.maxTokenWidth) / 2));
    const inset = cta ? Math.min(cells ? 1 : 12, room) : 0;
    const textWidth = innerWidth - 2 * inset;
    const metrics = measured.requiredWidth <= textWidth ? measured : measure(text, name, textWidth, cells);
    const { requiredWidth, requiredHeight, lineCount } = metrics;
    const boxWidth = cta ? Math.min(innerWidth, Math.max(touch, requiredWidth + 2 * inset)) : innerWidth;
    const boxHeight = Math.max(touch, requiredHeight + (touch ? 16 : 0));
    const y = nextY();
    const textBox = Object.freeze({ x: x + inset, y: y + (boxHeight - requiredHeight) / 2,
      width: boxWidth - 2 * inset, height: requiredHeight });
    slots[name] = Object.freeze({ x, y, width: boxWidth, height: boxHeight, textBox,
      lineCount, lineHeight: requiredHeight / lineCount });
    bottom = y + boxHeight;
    if (requiredWidth > textBox.width) {
      add('text-horizontal-overflow', name, 'an unbreakable token exceeds its box', requiredWidth - textBox.width);
    }
    if (boxWidth < touch) add('touch-width', name, 'the target needs 44 pixels of width', touch - boxWidth);
  }

  const height = bottom === 0 ? 0 : bottom + padding;
  if (height > maxHeight) add('vertical-overflow', 'card', 'the card exceeds its height budget', height - maxHeight);
  return Object.freeze({ surface, unit: cells ? 'cell' : 'px', width, height, baselineStep,
    slots: Object.freeze(slots), findings: Object.freeze(findings) });
}
