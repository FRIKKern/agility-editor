// Which side-by-side Web blocks a surface stacks in one column. Sections, layouts, frames, places, blocks and areas
// are read as own data: no getter or page-replaceable prototype member runs, a prototype never supplies a key or a
// line, a list length is read once and must be one, and a hostile proxy reads as no data instead of throwing.
import { sideBySide } from './side-by-side.js';

// Taken once, so a page that replaces either cannot change what counts as held or as a visible id.
const setHas = Set.prototype.has;
const trim = String.prototype.trim;

/** Puts `value` at `index` as data: no setter on a prototype runs, Object.prototype.get cannot make it an accessor.
 * @param {object} list @param {number | string} index @param {unknown} value */
function put(list, index, value) {
  Object.defineProperty(list, index,
    Object.assign(Object.create(null), { value, writable: true, enumerable: true, configurable: true }));
}

/** The own data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] @returns {any} */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (entry === undefined || !Object.hasOwn(entry, 'value')) return undefined;
    return !enumerable || entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A list's own length, read once, when it is a safe integer from 0 to 2^32 - 1; else -1. @param {unknown} list */
function lengthOf(list) {
  let isList = false;
  try {
    isList = Array.isArray(list);
  } catch {
    return -1;
  }
  const length = isList ? own(list, 'length', false) : -1;
  return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** The value's own string keys, in property order; none when a trap throws. Indexes are kept below `length` when one
 * is given, ascending, so a sparse list is not walked hole by hole. @param {unknown} value @param {number} [length]
 * @returns {string[]} */
function keysOf(value, length = -1) {
  /** @type {PropertyKey[]} */ let keys;
  try {
    keys = value !== null && typeof value === 'object' ? Reflect.ownKeys(value) : [];
  } catch {
    return [];
  }
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    if (length < 0) {
      put(out, out.length, key);
      continue;
    }
    const index = Number(key);
    if (!Number.isSafeInteger(index) || index < 0 || index >= length || String(index) !== key) continue;
    let at = out.length;
    for (; at > 0 && Number(out[at - 1]) > index; at -= 1) put(out, at, out[at - 1]);
    put(out, at, key);
  }
  return out;
}

/** The first frame marked `ref` in a placed layout, and its name, with the layout and its frames each read once.
 * @param {unknown} layout @returns {{ name: string | undefined, frame: unknown }} */
function refOf(layout) {
  const frames = own(layout, 'mode') === 'place' ? own(layout, 'frames') : undefined;
  const names = keysOf(frames);
  for (let i = 0; i < names.length; i += 1) {
    const frame = own(frames, names[i]);
    if (own(frame, 'ref') === true) return { name: names[i], frame };
  }
  return { name: undefined, frame: undefined };
}

/** The frame Terminal projects by default and both surfaces use to check Web placement.
 * @param {unknown} section @returns {string | undefined} */
export function referenceFrame(section) {
  return refOf(own(section, 'layout')).name;
}

/** Whether `id` is in `held`: Set's own `has`, taken once; anything else holds nothing.
 * @param {ReadonlySet<string>} held @param {string} id */
function isHeld(held, id) {
  try {
    return Reflect.apply(setHas, held, [id]) === true;
  } catch {
    return false;
  }
}

/** A one-based grid line. @param {unknown} value @returns {value is number} */
const line = (value) => Number.isSafeInteger(value) && /** @type {number} */ (value) >= 1;

/** @typedef {{ id: string, top: number, left: number, bottom: number, right: number }} Box */

/** The reference frame's track count and its placed blocks, in block order. @param {unknown} section
 * @returns {{ cols: number, placed: Box[] }} */
function placedBlocks(section) {
  const blocks = own(section, 'blocks');
  const frame = refOf(own(section, 'layout')).frame;
  const cols = own(frame, 'cols');
  const places = own(frame, 'places');
  const length = lengthOf(blocks);
  /** @type {Box[]} */ const placed = [];
  if (length < 0 || !Number.isSafeInteger(cols) || cols < 1 || !places) return { cols: 0, placed };
  const indexes = keysOf(blocks, length);
  for (let i = 0; i < indexes.length; i += 1) {
    const id = own(own(blocks, indexes[i]), 'id');
    if (typeof id !== 'string' || !Reflect.apply(trim, id, [])) continue;
    const area = own(own(places, id), 'area');
    if (lengthOf(area) !== 4) continue;
    const top = own(area, 0), left = own(area, 1), bottom = own(area, 2), right = own(area, 3);
    if (line(top) && line(left) && line(bottom) && line(right) && top < bottom && left < right && right <= cols + 1) {
      put(placed, placed.length, { id, top, left, bottom, right });
    }
  }
  return { cols, placed };
}

/** The Web reference frame's side-by-side bands (side-by-side.js), with the frame's track count.
 * @param {unknown} section */
export function webColumns(section) {
  const found = placedBlocks(section), placed = found.placed;
  /** @type {{ id: string, area: [number, number, number, number] }[]} */ const items = [];
  for (let i = 0; i < placed.length; i += 1) {
    const box = placed[i];
    put(items, i, { id: box.id, area: [box.top, box.left, box.bottom, box.right] });
  }
  return { cols: found.cols, bands: sideBySide(items) };
}

/** Whether two placed blocks share rows and no column. @param {Box} a @param {Box} b */
const beside = (a, b) => a.top < b.bottom && b.top < a.bottom && (a.right <= b.left || b.right <= a.left);

/** The placed blocks in reading order, top then left; a stable insertion, so ties keep block order.
 * @param {unknown} section */
function readingPlaces(section) {
  const placed = placedBlocks(section).placed;
  /** @type {Box[]} */ const out = [];
  for (let i = 0; i < placed.length; i += 1) {
    const box = placed[i];
    let at = i;
    for (; at > 0 && (out[at - 1].top > box.top || (out[at - 1].top === box.top && out[at - 1].left > box.left));
      at -= 1) put(out, at, out[at - 1]);
    put(out, at, box);
  }
  return out;
}

/** The placement lost when side-by-side Web blocks become a single-column stack: the first such block in reading
 * order that the surface does not lay out in columns (`held`).
 * @param {unknown} section @param {ReadonlySet<string>} [held] */
export function webPlacementLoss(section, held = new Set()) {
  const placed = readingPlaces(section);
  for (let i = 0; i < placed.length; i += 1) {
    if (isHeld(held, placed[i].id)) continue;
    for (let j = 0; j < placed.length; j += 1) {
      if (beside(placed[i], placed[j])) {
        return { path: 'layout', reason: 'Web placement becomes a single-column stack.', blockId: placed[i].id };
      }
    }
  }
  return undefined;
}

/** Each group of blocks Web places side by side that the surface stacks in one column, in reading order: blocks that
 * share rows, joined through each other, with any of them not laid out in columns (`held`).
 * @param {unknown} section @param {ReadonlySet<string>} [held] @returns {string[][]} */
export function webStackGroups(section, held = new Set()) {
  const placed = readingPlaces(section);
  // Groups by block id, joined by root: records with no prototype, so an id like __proto__ is a plain key.
  /** @type {Record<string, string>} */ const parent = Object.create(null);
  /** @type {Record<string, true>} */ const joined = Object.create(null);
  const root = (/** @type {string} */ id) => {
    let at = id;
    while (Object.hasOwn(parent, at) && parent[at] !== at) at = parent[at];
    return at;
  };
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = 0; j < placed.length; j += 1) {
      const a = root(placed[i].id), b = root(placed[j].id);
      if (placed[i].id === placed[j].id || !beside(placed[i], placed[j])) continue;
      if (a !== b) put(parent, b, a);
      put(parent, a, a);
      put(joined, a, true);
    }
  }
  /** @type {Record<string, number>} */ const slot = Object.create(null);
  /** @type {string[][]} */ const groups = [];
  /** @type {boolean[]} */ const open = [];
  for (let i = 0; i < placed.length; i += 1) {
    const id = placed[i].id, at = root(id);
    if (!Object.hasOwn(joined, at)) continue;
    if (!Object.hasOwn(slot, at)) {
      put(slot, at, groups.length);
      put(open, groups.length, false);
      put(groups, groups.length, []);
    }
    const group = groups[slot[at]];
    put(group, group.length, id);
    if (!isHeld(held, id)) put(open, slot[at], true);
  }
  /** @type {string[][]} */ const out = [];
  for (let i = 0; i < groups.length; i += 1) if (open[i]) put(out, out.length, groups[i]);
  return out;
}
