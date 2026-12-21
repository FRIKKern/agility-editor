// Own-data reads for reading-outline.js. A document, its blocks, the layouts and their boxes are read through one
// outline-read.js reader per call: each (object, key) is asked once, as own enumerable data, so no getter, iterator,
// prototype or replaced built-in supplies a value, and a proxy whose trap throws, or a revoked one, reads as absent
// data. Built-ins are taken at load, so a page that replaces one later changes nothing.
import { isDataRecord } from '../model/intent.js';
import { call, isObject, newMap, push, saved } from './outline-read.js';

/** @typedef {import('./outline-read.js').Read} Read */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ blockId: string, level: number }} Heading */

const GLOBAL = globalThis;
const { isFinite: finite, isSafeInteger: safe } = GLOBAL.Number;
export const SavedTypeError = GLOBAL.TypeError, SavedRangeError = GLOBAL.RangeError;
const { mapGet, mapSet, mapHas, mapDelete, trim, min, max } = saved, round = GLOBAL.Math.round;
const BOX = 'expected finite box coordinates and positive extents';
const RANK = { __proto__: null, web: 0, mail: 1, tui: 2 };
const isFiniteNumber = (/** @type {unknown} */ v) => call(finite, undefined, [v]);

/** Surface order for results: web, mail, tui; -1 for none. @param {unknown} surface */
export const rankOf = (surface) => typeof surface === 'string' && RANK[surface] !== undefined ? RANK[surface] : -1;

/** A heading level from 1 to 6 for a finite number, else 2, as outline.js levelOf. @param {unknown} raw */
const levelOf = (raw) => typeof raw === 'number' && isFiniteNumber(raw)
  ? call(min, undefined, [6, call(max, undefined, [1, call(round, undefined, [raw])])]) : 2;

/** Content block IDs in authored order, each block by ID and each heading's level. Sections are walked with a stack
 * of their own; a section inside itself, a block list that is no list, or an ID that is empty or seen is refused.
 * @param {Read} read @param {unknown} doc */
export function authoredBlocks(read, doc) {
  /** @type {string[]} */ const order = [];
  const blocks = newMap(), headings = newMap(), open = newMap();
  /** @type {{ container: unknown, list: unknown[], at: number }[]} */ const stack = [];
  const enter = (/** @type {unknown} */ container) => {
    const list = read.list(read.field(container, 'blocks'));
    if (list === null) throw new SavedTypeError('expected an authored block list');
    if (call(mapHas, open, [container])) throw new SavedTypeError('a section cannot contain itself');
    if (isObject(container)) call(mapSet, open, [container, true]);
    push(stack, { container, list, at: 0 });
  };
  const walk = (/** @type {unknown} */ container) => {
    enter(container);
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.at >= top.list.length) {
        stack.length -= 1;
        call(mapDelete, open, [top.container]);
        continue;
      }
      const block = top.list[top.at++], type = read.field(block, 'type');
      if (type === 'section') {
        enter(block);
        continue;
      }
      const id = read.field(block, 'id');
      if (typeof id !== 'string' || !call(trim, id, []) || call(mapHas, blocks, [id])) {
        throw new SavedTypeError('authored blocks need unique, nonempty IDs');
      }
      push(order, id);
      call(mapSet, blocks, [id, block]);
      if (type === 'heading' || typeof read.field(block, 'heading') === 'string') {
        call(mapSet, headings, [id, { blockId: id, level: levelOf(read.field(block, 'level')) }]);
      }
    }
  };
  const sections = read.field(doc, 'sections');
  if (sections) {
    const list = read.list(sections);
    if (list === null) throw new SavedTypeError('expected an authored block list');
    for (let i = 0; i < list.length; i++) walk(list[i]);
  } else {
    walk(doc);
  }
  return { order, /** @type {Map<string, unknown>} */ blocks, /** @type {Map<string, Heading>} */ headings };
}

/** An H1, an explicitly primary heading, or a CTA not authored secondary or tertiary. An intent counts only as a
 * plain data record. @param {Read} read @param {unknown} block @param {Heading | undefined} heading */
export function isPrimary(read, block, heading) {
  let intent = read.field(block, 'intent');
  try {
    if (!isDataRecord(intent)) intent = undefined;
  } catch {
    intent = undefined;
  }
  const of = (/** @type {string} */ key) => intent === undefined ? undefined : read.field(intent, key);
  const priority = of('emphasis') ?? read.field(block, 'priority');
  if (heading) return heading.level === 1 || priority === 'primary';
  const type = read.field(block, 'type');
  const isCta = type === 'action' || type === 'button' || (of('role') ?? read.field(block, 'role')) === 'cta';
  return isCta && priority !== 'secondary' && priority !== 'tertiary';
}

/** @param {Read} read @param {unknown} layout */
export function layoutIdentity(read, layout) {
  const raw = read.field(layout, 'surface'), width = read.field(layout, 'width');
  const direction = read.field(layout, 'direction') ?? 'ltr', surface = raw === 'email' ? 'mail' : raw;
  if (rankOf(surface) < 0) throw new SavedRangeError('expected a web, mail or tui surface');
  if (!isFiniteNumber(width) || width <= 0 || (surface === 'tui' && !call(safe, undefined, [width]))) {
    throw new SavedRangeError('expected a positive viewport width in pixels or whole terminal columns');
  }
  if (direction !== 'ltr' && direction !== 'rtl') throw new SavedRangeError('expected ltr or rtl direction');
  return { surface: /** @type {'web' | 'mail' | 'tui'} */ (surface), width: /** @type {number} */ (width), direction };
}

/** Each measured box as [id, area] in the grid deriver's numeric edges, the inline axis reflected for right-to-left.
 * @param {Read} read @param {unknown} layout @param {'ltr' | 'rtl'} direction
 * @returns {Map<string, [string, Area]>} */
export function measuredBoxes(read, layout, direction) {
  const boxes = read.list(read.field(layout, 'boxes'));
  if (boxes === null) throw new SavedTypeError('expected a list of measured boxes');
  const tolerance = read.field(layout, 'verticalTolerance') ?? 0;
  if (!isFiniteNumber(tolerance) || tolerance < 0) {
    throw new SavedRangeError('expected a finite, nonnegative vertical tolerance');
  }
  const byId = newMap();
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i], id = read.field(box, 'id');
    if (typeof id !== 'string' || !call(trim, id, []) || call(mapHas, byId, [id])) {
      throw new SavedTypeError('measured boxes need unique, nonempty IDs');
    }
    const x = read.field(box, 'x'), y = read.field(box, 'y'), w = read.field(box, 'width');
    const h = read.field(box, 'height');
    const sizes = [x, y, w, h];
    for (let k = 0; k < 4; k++) {
      if (typeof sizes[k] !== 'number') throw new SavedRangeError(BOX);
    }
    const right = x + w, bottom = y + h, bandEnd = bottom + tolerance;
    const edges = [x, y, w, h, right, bandEnd];
    for (let k = 0; k < 6; k++) {
      if (!isFiniteNumber(edges[k])) throw new SavedRangeError(BOX);
    }
    if (right <= x || bottom <= y) throw new SavedRangeError(BOX);
    const area = direction === 'rtl' ? [y, -right, bandEnd, -x] : [y, x, bandEnd, right];
    call(mapSet, byId, [id, [id, /** @type {Area} */ (area)]]);
  }
  return byId;
}

export { mapGet, mapHas, mapSet };
