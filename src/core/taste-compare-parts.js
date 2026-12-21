// The parts of a taste comparison that read one capture: its blocks, boxes, bindings and flourishes, and the gaps
// between boxes. They read only the plain copies taste-compare-read.js makes (records with no prototype, exact lists)
// and run on built-ins taken at load: indexed loops, no spread or iterator, and maps keyed in a list of their own.
import { fieldPath } from '../model/binding.js';
import { apply, isArray, put } from './taste-compare-read.js';

const construct = Reflect.construct, ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn;
const isFinite = Number.isFinite, trim = String.prototype.trim, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

/** @typedef {import('./taste-compare.js').Rect} Rect */
/** @typedef {import('./taste-compare.js').Box} Box */
/** @typedef {import('./taste-compare.js').Side} Side */
/** @typedef {import('./taste-compare.js').Issue} Issue */
/** @typedef {{ n: number, from: number, to: number }} Gap */
/** @typedef {(check: string, code: string, blockId?: unknown, field?: unknown) => void} Report */
/** @template V @typedef {{ __proto__?: null, keys: string[], map: Map<string, V> }} Index */
/** @typedef {Record<string, unknown>} Data a record copy with no prototype */

/** A record copy as itself; a list, a primitive or null as an empty record, so no prototype supplies a key.
 * @param {unknown} value @returns {Data} */
export const rec = (value) => value !== null && typeof value === 'object' && !apply(isArray, undefined, [value])
  ? /** @type {Data} */ (value) : { __proto__: null };
/** @param {unknown} value @returns {value is number} */
export const finite = (value) => apply(isFinite, undefined, [value]);
/** @param {unknown} value */
export const positive = (value) => finite(value) && /** @type {number} */ (value) > 0;
/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;

/** An index that keeps its keys in the order they came. @template V @returns {Index<V>} */
export const newIndex = () => ({ __proto__: null, keys: [],
  map: /** @type {Map<string, V>} */ (construct(SavedMap, [])) });
/** @template V @param {Index<V>} index @param {unknown} key */
export const holds = (index, key) => apply(mapHas, index.map, [key]);
/** @template V @param {Index<V>} index @param {unknown} key @returns {V | undefined} */
export const lookup = (index, key) => apply(mapGet, index.map, [key]);
/** @template V @param {Index<V>} index @param {string} key @param {V} value */
export function store(index, key, value) {
  if (!holds(index, key)) put(index.keys, index.keys.length, key);
  apply(mapSet, index.map, [key, value]);
}
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** A reporter of issues on one side. @param {Issue[]} issues @param {Side} side @returns {Report} */
export function reporter(issues, side) {
  return (check, code, blockId, field) => {
    /** @type {Record<string, unknown>} */ const issue = { check, code, side };
    if (blockId !== undefined) put(issue, 'blockId', blockId);
    if (field !== undefined) put(issue, 'field', field);
    append(issues, issue);
  };
}

/** @param {unknown} box */
export function validRect(box) {
  const b = rec(box);
  return finite(b.x) && finite(b.y) && positive(b.w) && positive(b.h);
}

/** @param {unknown} box @param {unknown} snapshot */
export function inside(box, snapshot) {
  const b = /** @type {Rect} */ (rec(box)), s = rec(snapshot);
  const width = /** @type {number} */ (plain(s.width)), height = /** @type {number} */ (plain(s.height));
  return b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height;
}

/** A primitive as itself; an object or symbol as NaN, so comparing it runs no member of the caller's and throws not.
 * @param {unknown} value */
const plain = (value) => (value !== null && typeof value === 'object') || typeof value === 'symbol' ? NaN : value;

/** A box's [top, left, bottom, right] lines when each is a finite number and the box is not inside out.
 * @param {unknown} box @returns {number[] | undefined} */
function edges(box) {
  const { x, y, w, h } = rec(box);
  if (!finite(x) || !finite(y) || !finite(w) || !finite(h)) return undefined;
  const area = [y, x, y + h, x + w];
  for (let i = 2; i < 4; i += 1) if (!finite(area[i])) return undefined;
  return area[0] <= area[2] && area[1] <= area[3] ? area : undefined;
}

/** @param {number} a0 @param {number} a1 @param {number} b0 @param {number} b1 @returns {Gap | null} */
function span(a0, a1, b0, b1) {
  const gap = b0 >= a1 ? { n: b0 - a1, from: a1, to: b0 } : a0 >= b1 ? { n: a0 - b1, from: b1, to: a0 } : null;
  return gap !== null && finite(gap.n) ? gap : null;
}

/** The rows and columns empty between two boxes; neither where a box has no lines.
 * @param {unknown} a @param {unknown} b @returns {{ col: Gap | null, row: Gap | null }} */
export function gaps(a, b) {
  const p = edges(a), q = edges(b);
  if (p === undefined || q === undefined) return { col: null, row: null };
  return { col: span(p[1], p[3], q[1], q[3]), row: span(p[0], p[2], q[0], q[2]) };
}

/** @param {unknown} a @param {unknown} b */
export function overlaps(a, b) {
  const { row, col } = gaps(a, b);
  return !row && !col;
}

/** Whether two copies hold the same data. @param {unknown} a @param {unknown} b @returns {boolean} */
export function sameData(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const list = apply(isArray, undefined, [a]);
  if (list !== apply(isArray, undefined, [b])) return false;
  const keys = apply(ownKeys, undefined, [a]), other = apply(ownKeys, undefined, [b]);
  if (keys.length !== other.length) return false;
  const x = /** @type {Data} */ (a), y = /** @type {Data} */ (b);
  for (let i = 0; i < keys.length; i += 1) {
    const key = /** @type {string} */ (keys[i]);
    if (!apply(hasOwn, undefined, [b, key]) || (key !== 'length' || !list) && !sameData(x[key], y[key])) return false;
  }
  return true;
}

/** The bindings of a capture or block by field, each named once. @param {unknown} rows @param {Report} report
 * @param {string} [id] @returns {Index<unknown>} */
export function bindings(rows, report, id) {
  /** @type {Index<unknown>} */ const fields = newIndex();
  if (rows === undefined) return fields;
  if (!apply(isArray, undefined, [rows])) report('bindings', 'invalid-bindings', id);
  else for (let i = 0; i < /** @type {unknown[]} */ (rows).length; i += 1) {
    const row = /** @type {unknown[]} */ (rows)[i], field = rec(row).field;
    if (!fieldPath(field)) report('bindings', 'invalid-binding', id);
    else if (holds(fields, field)) report('bindings', 'duplicate-binding', id, field);
    else store(fields, /** @type {string} */ (field), row);
  }
  return fields;
}

/** A capture's blocks by id, and its aspect when it is sized. @param {unknown} snapshot @param {Side} side
 * @param {Issue[]} issues @returns {{ blocks: Index<Data>, aspect: number | null }} */
export function inspect(snapshot, side, issues) {
  /** @type {Index<Data>} */ const blocks = newIndex();
  const report = reporter(issues, side), s = rec(snapshot);
  const { width, height, unitAspect = 1, blocks: rows, legible } = s;
  const numbers = typeof width === 'number' && typeof height === 'number' && typeof unitAspect === 'number';
  const aspect = numbers ? (width / height) * unitAspect : NaN;
  const sized = positive(width) && positive(height) && positive(unitAspect) && positive(aspect);
  const list = /** @type {unknown[]} */ (apply(isArray, undefined, [rows]) ? rows : []);
  if (!sized || !list.length) report('legibility', 'incomplete-snapshot');
  if (legible === false) report('legibility', 'unreadable-snapshot');
  for (let i = 0; i < list.length; i += 1) {
    const block = rec(list[i]), blockId = block.id, box = block.box, b = /** @type {Box} */ (rec(box));
    if (!named(blockId) || holds(blocks, blockId)) {
      report('reading-order', 'invalid-block-id');
      continue;
    }
    store(blocks, blockId, block);
    if (!validRect(box) || !positive(b.content_w) || !positive(b.content_h)) {
      report('legibility', 'invalid-content-box', blockId);
    } else if ((sized && !inside(box, s)) || b.content_w > b.w || b.content_h > b.h) {
      report('legibility', 'clipped-content', blockId);
    }
    if (block.legible === false) report('legibility', 'unreadable-content', blockId);
  }
  /** @type {Data[]} */ const boxes = boxed(blocks);
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (!overlaps(boxes[j].box, boxes[i].box)) continue;
      report('legibility', 'overlapping-content', boxes[i].id);
      break;
    }
  }
  return { blocks, aspect: sized ? aspect : null };
}

/** The blocks with a valid box, in order. @param {Index<Data>} blocks @returns {Data[]} */
export function boxed(blocks) {
  /** @type {Data[]} */ const out = [];
  for (let i = 0; i < blocks.keys.length; i += 1) {
    const block = /** @type {Data} */ (lookup(blocks, blocks.keys[i]));
    if (validRect(block.box)) append(out, block);
  }
  return out;
}

/** A capture's flourishes by id. @param {unknown} rows @param {Report} report @returns {Index<Data>} */
export function readFlourishes(rows, report) {
  /** @type {Index<Data>} */ const art = newIndex();
  if (rows === undefined) return art;
  if (!apply(isArray, undefined, [rows])) report('legibility', 'invalid-flourishes');
  else for (let i = 0; i < /** @type {unknown[]} */ (rows).length; i += 1) {
    const value = /** @type {unknown[]} */ (rows)[i], item = rec(value);
    if (!named(item.id) || !named(item.form) || holds(art, item.id) || !validRect(item.box)) {
      report('legibility', 'invalid-flourish');
    } else store(art, item.id, item);
    if (value && apply(hasOwn, undefined, [item, 'bindings'])) report('bindings', 'bound-flourish', item.id);
  }
  return art;
}
