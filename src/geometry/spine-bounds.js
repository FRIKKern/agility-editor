import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, toLegacySurfaceId } from '../model/surface-id.js';
import { computeSurfaceGrid } from './surface-grid.js';

/** @typedef {import('./surface-grid.js').Insets} Insets */
/** @typedef {import('./surface-grid.js').Bounds} Bounds */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceIdInput */
/** @typedef {{surface: SurfaceIdInput, width: number, height?: number, insets?: Readonly<Insets>}} Viewport */
/** @typedef {{x: number, y: number, width: number, height: number}} Rect */
/** @typedef {{left: number, top: number, right: number, bottom: number}} Edges */
/** @typedef {{id: string, parentId?: string, type?: string, interactive?: boolean,
 *   binding?: {field: string}, box?: Readonly<Rect>}} SpineElement */
/** @typedef {{id: string, parentId?: string, field?: string, interactive: boolean,
 *   box?: Rect, index: number}} Element */
/** @typedef {import('../model/types.js').Finding & {
 *   elementId: string, field: string, siblingId?: string
 * }} Finding */

const VIEWPORT_HEIGHTS = {
  web: new Map([[1280, 720], [375, 667]]),
  email: new Map([[600, undefined], [320, undefined]]),
  tui: new Map([[120, 40], [80, 24]]),
};
const ACTIONS = new Set(['action', 'button', 'link']);
const TOUCH_SIZE = 44;
const PIXEL_EPSILON = 1e-7; // Fractional track boundaries can accumulate rounding error.

/** @param {unknown} value @param {string} label @returns {Record<string, unknown>} */
function dataRecord(value, label) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${label} must be a plain data record`);
  return value;
}

/** @param {object} record @param {string | number} key */
function ownData(record, key) {
  const entry = Object.getOwnPropertyDescriptor(record, key);
  if (!entry) return undefined;
  if (!Object.hasOwn(entry, 'value')) throw new TypeError(`${key} must be a data property`);
  return entry.value;
}

/** Compute a viewport-relative safe area. Web defaults to its fold height, Email to continuous flow,
 * and TUI to the fixed cell height for its width. Insets reserve space on any bounded edge.
 * @param {Readonly<Viewport>} viewport */
export function computeSurfaceSafeFrame(viewport) {
  const input = dataRecord(viewport, 'viewport');
  const surface = normalizeSurfaceId(ownData(input, 'surface'));
  const width = ownData(input, 'width');
  const heights = VIEWPORT_HEIGHTS[surface];
  if (!heights.has(width)) throw new RangeError('expected a Spine viewport width for this surface');
  const presetHeight = heights.get(width);
  const requestedHeight = ownData(input, 'height');
  const height = requestedHeight === undefined ? presetHeight : requestedHeight;
  if (surface === 'tui' && height !== presetHeight) throw new RangeError('expected the matching TUI viewport height');
  const reserved = ownData(input, 'insets');
  const sides = reserved === undefined ? {} : dataRecord(reserved, 'insets');
  const insets = {
    top: ownData(sides, 'top'), right: ownData(sides, 'right'),
    bottom: ownData(sides, 'bottom'), left: ownData(sides, 'left'),
  };
  const grid = computeSurfaceGrid({ surface: toLegacySurfaceId(surface), width, height, insets });
  return Object.freeze({ surface, width, height: height ?? null, unit: grid.unit,
    safeArea: Object.freeze(grid.sheet ?? grid.safeArea), minTouchSize: surface === 'tui' ? null : TOUCH_SIZE });
}

/** @param {unknown} value @param {boolean} cells @returns {Rect} */
function readBox(value, cells) {
  const input = dataRecord(value, 'box');
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((key) => ownData(input, key));
  const valid = (/** @type {unknown} */ n) => typeof n === 'number' && Math.abs(n) <= Number.MAX_SAFE_INTEGER
    && (!cells || Number.isSafeInteger(n));
  if (![x, y, width, height].every(valid) || width < 0 || height < 0 || ![x + width, y + height].every(valid)) {
    throw new RangeError(`expected valid box bounds in ${cells ? 'whole cells' : 'pixels'}`);
  }
  return { x, y, width, height };
}

/** @param {unknown} value */
const isId = (value) => typeof value === 'string' && value.trim().length > 0;

/** @param {unknown} values @param {boolean} cells */
function readElements(values, cells) {
  if (!Array.isArray(values) || Object.getPrototypeOf(values) !== Array.prototype) {
    throw new TypeError('expected a standard Spine element array');
  }
  const length = ownData(values, 'length');
  if (Reflect.ownKeys(values).length !== length + 1) throw new TypeError('expected a dense Spine element array');
  /** @type {Map<string, Element>} */ const elements = new Map();
  let hasBinding = false;
  for (let index = 0; index < length; index++) {
    const entry = Object.getOwnPropertyDescriptor(values, index);
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) throw new TypeError('expected own data array entries');
    const input = dataRecord(entry.value, 'element');
    const id = ownData(input, 'id');
    if (!isId(id) || elements.has(id)) throw new TypeError('elements need unique, nonempty ids');
    const parentId = ownData(input, 'parentId');
    if (parentId !== undefined && !isId(parentId)) throw new TypeError('parentId must be a nonempty id');
    const binding = ownData(input, 'binding');
    const field = binding === undefined ? undefined : ownData(dataRecord(binding, 'binding'), 'field');
    if (binding !== undefined && !fieldPath(field)) throw new TypeError('binding needs a safe field path');
    const type = ownData(input, 'type');
    const interactive = ownData(input, 'interactive');
    if (type !== undefined && !isId(type)) throw new TypeError('type must be a nonempty string');
    if (interactive !== undefined && typeof interactive !== 'boolean') {
      throw new TypeError('interactive must be boolean');
    }
    const box = ownData(input, 'box');
    elements.set(id, { id, parentId, field, interactive: interactive ?? ACTIONS.has(type), index,
      box: box === undefined ? undefined : readBox(box, cells) });
    hasBinding ||= field !== undefined;
  }
  if (!hasBinding) throw new TypeError('expected at least one bound Spine element');
  return elements;
}

/** @param {Bounds} box @returns {Edges} */
function edges({ x, y, width, height }) {
  return { left: x, top: y, right: x + width, bottom: height === null ? Infinity : y + height };
}

/** @param {Edges} a @param {Edges} b @returns {Edges} */
function intersection(a, b) {
  return { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
}

/** Each container clips to the safe area and all its ancestors. Resolve shared ancestors once.
 * @param {Map<string, Element>} elements @param {Edges} safe */
function containerFrames(elements, safe) {
  /** @type {Map<string | undefined, Edges | null>} */ const frames = new Map([[undefined, safe]]);
  for (const id of elements.keys()) {
    const pending = [];
    const seen = new Set();
    let parent = id;
    while (!frames.has(parent)) {
      const element = elements.get(parent);
      if (!element) throw new TypeError(`unknown Spine parent ${parent}`);
      if (seen.has(parent)) throw new TypeError('Spine parent cycle');
      seen.add(parent);
      pending.push(element);
      parent = element.parentId;
    }
    let frame = frames.get(parent);
    while (pending.length) {
      const element = pending.pop();
      frame = frame && element.box ? intersection(frame, edges(element.box)) : null;
      frames.set(element.id, frame);
    }
  }
  return frames;
}

/** Audit measured, viewport-relative boxes for one Tier-1 viewport. Supply containers and unbound siblings
 * in the same list when they affect the fit of a bound element. Roots share the safe area as their container.
 * Box dimensions describe allocated space and, for interactive elements, the hit target.
 * Findings follow input order and report each overlapping sibling pair once.
 * @param {Readonly<Viewport>} viewport @param {readonly Readonly<SpineElement>[]} elements */
export function auditSpineBounds(viewport, elements) {
  const frame = computeSurfaceSafeFrame(viewport);
  const epsilon = frame.unit === 'cell' ? 0 : PIXEL_EPSILON;
  const byId = readElements(elements, frame.unit === 'cell');
  const containers = containerFrames(byId, edges(frame.safeArea));
  /** @type {Readonly<Finding>[]} */ const findings = [];
  /** @type {Map<string | undefined, {element: Element, span: Edges}[]>} */ const siblings = new Map();
  /** @param {Element} element @param {string} code @param {string} message @param {string} [siblingId] */
  const add = ({ id, field, index }, code, message, siblingId) => findings.push(Object.freeze({
    code, path: `elements[${index}].box`, message, elementId: id, field,
    ...(siblingId === undefined ? {} : { siblingId }),
  }));

  for (const element of byId.values()) {
    const { box, field, parentId } = element;
    const container = containers.get(parentId);
    if (!box || box.width === 0 || box.height === 0 || !container) {
      if (field !== undefined) add(element, 'unallocated', 'The bound element has no allocated box.');
      continue;
    }
    const span = edges(box);
    if (field !== undefined) {
      const horizontal = container.left - span.left > epsilon || span.right - container.right > epsilon;
      const vertical = container.top - span.top > epsilon || span.bottom - container.bottom > epsilon;
      if (horizontal || vertical) add(element, 'box-clipping', 'The box extends past its clipping frame.');
      if (horizontal) add(element, 'horizontal-overflow', 'The box extends past its container horizontally.');
      const min = frame.minTouchSize;
      if (element.interactive && min !== null && (box.width < min || box.height < min)) {
        add(element, 'touch-target', `The interactive box needs at least ${min} pixels on each axis.`);
      }
    }

    let group = siblings.get(parentId);
    if (!group) siblings.set(parentId, group = []);
    for (const peer of group) {
      if (field === undefined && peer.element.field === undefined) continue;
      const shared = intersection(span, peer.span);
      if (shared.right - shared.left <= epsilon || shared.bottom - shared.top <= epsilon) continue;
      const [bound, sibling] = peer.element.field === undefined ? [element, peer.element] : [peer.element, element];
      add(bound, 'sibling-overlap', 'The box overlaps a sibling.', sibling.id);
    }
    group.push({ element, span });
  }
  return Object.freeze({ ok: findings.length === 0, frame, findings: Object.freeze(findings) });
}
