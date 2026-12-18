// Selection and group arrangement for one section. Areas use 1-based grid lines with exclusive ends.
// Inputs are read as own enumerable data, each (object, key) once per call even when shared: a getter, an inherited
// key, a hole or a throwing or revoked proxy gives nothing and throws nothing. Built-ins are taken at load.

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {{ x: number, y: number, width: number, height: number }} Box */
/** @typedef {{ derived?: Record<string, Place> }} FrameOptions */

const SavedMap = Map, SavedSet = Set, apply = Reflect.apply, ownKeys = Reflect.ownKeys;
const { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const { has: setHas, add: setAdd, delete: setDelete } = Set.prototype;
const { getOwnPropertyDescriptor: describe, defineProperty, hasOwn, create, assign } = Object;
const isArray = Array.isArray, isInteger = Number.isInteger, { max, min } = Math;
const LIST = Symbol('list'), NONE = Symbol('none');
const EDGE_INDEX = { __proto__: null, top: 0, left: 1, bottom: 2, right: 3 };

const isObject = (v) => v !== null && typeof v === 'object', num = (v) => typeof v === 'number' ? v : NaN;
// Array.isArray, but a revoked proxy is no list.
function isList(v) {
  try {
    return isArray(v);
  } catch {
    return false;
  }
}

// Defines a key past any setter, with a descriptor that has no prototype.
function put(on, key, value) {
  defineProperty(on, key, assign(create(null), { value, enumerable: true, writable: true, configurable: true }));
}
const push = (list, value) => put(list, list.length, value);

// One call's readers. `read` describes each (object, key) once (0 and "0" one key): an own enumerable data value
// (any own data value with `any`), else NONE. `field` reads a record, no list. `listOf` copies a list once, a hole as
// its own undefined, or null when its own length is not 0 to 65535.
function reader() {
  const reads = new SavedMap();
  function seenOf(value) {
    let seen = apply(mapGet, reads, [value]);
    if (seen === undefined) apply(mapSet, reads, [value, seen = new SavedMap()]);
    return seen;
  }
  function read(value, key, any = false) {
    if (!isObject(value)) return NONE;
    const k = typeof key === 'number' ? '' + key : key, seen = seenOf(value);
    if (!apply(mapHas, seen, [k])) {
      let found = NONE;
      try {
        const entry = describe(value, k);
        if (entry !== undefined && (any || entry.enumerable === true) && hasOwn(entry, 'value')) found = entry.value;
      } catch {}
      apply(mapSet, seen, [k, found]);
    }
    return apply(mapGet, seen, [k]);
  }
  const own = (value, key) => { const v = read(value, key); return v === NONE ? undefined : v; };
  const field = (value, key) => typeof key === 'string' && !isList(value) ? own(value, key) : undefined;
  function listOf(list) {
    if (!isList(list)) return null;
    const seen = seenOf(list);
    if (!apply(mapHas, seen, [LIST])) {
      const n = read(list, 'length', true);
      const out = typeof n === 'number' && isInteger(n) && n >= 0 && n <= 65535 ? [] : null;
      for (let i = 0; out && i < n; i++) put(out, i, own(list, i));
      apply(mapSet, seen, [LIST, out]);
    }
    return apply(mapGet, seen, [LIST]);
  }
  // The reading order: the blocks' ids, a hole no block.
  function orderOf(section) {
    const blocks = field(section, 'blocks'), n = listOf(blocks)?.length ?? 0, out = [];
    for (let i = 0; i < n; i++) {
      const block = read(blocks, i);
      if (block !== NONE) push(out, field(block, 'id'));
    }
    return out;
  }
  // The frame as the editor draws it, stored or the implied compact one, with its places or the derived ones.
  function frameOf(section, frame, derived) {
    const frames = field(field(section, 'layout'), 'frames');
    const f = isList(frames) || typeof frame !== 'string' ? 0 : read(frames, frame), pinned = field(f, 'places');
    const implied = f === NONE && frame === 'compact' && field(field(frames, 'wide'), 'ref') === true;
    if (f === NONE ? !implied : !f) return null;
    return { places: pinned ?? derived, pinned, cols: implied ? 8 : num(field(f, 'cols')) };
  }
  // A copy of own data, shared values shared as structuredClone keeps them; a function or a symbol (as there),
  // nesting past depth 64 or an unreadable list or record throws.
  function copyData(made, value, depth) {
    if (typeof value === 'function' || typeof value === 'symbol' || depth > 64) throw new RangeError('no data');
    if (!isObject(value)) return value;
    if (apply(mapHas, made, [value])) return apply(mapGet, made, [value]);
    const listed = isList(value), list = listed ? listOf(value) : null;
    if (listed && !list) throw new RangeError('no list');
    const keys = list ?? ownKeys(value);
    /** @type {any} */ const out = list ? [] : {};
    apply(mapSet, made, [value, out]);
    for (let i = 0; i < keys.length; i++) {
      const key = list ? i : keys[i], item = list ? list[i] : typeof key === 'string' ? read(value, key) : NONE;
      if (item !== NONE) put(out, key, copyData(made, item, depth + 1));
    }
    return out;
  }
  return {
    field, listOf, orderOf, frameOf, copy: (value) => copyData(new SavedMap(), value, 0),
    // A block's area as four numbers, or null.
    areaOf: (places, id) => four(listOf(field(field(places, id), 'area'))),
  };
}

// Item i of a copy if a number, else NaN; the first four items of a copy, or null.
const at = (list, i) => list && isInteger(i) && i >= 0 && i < list.length ? num(list[i]) : NaN;
const four = (list) => list && [at(list, 0), at(list, 1), at(list, 2), at(list, 3)];

// A list's items as a set, and how many differ.
function setOf(list) {
  const set = new SavedSet();
  let size = 0;
  for (let i = 0; i < list.length; i++) if (!apply(setHas, set, [list[i]])) size++, apply(setAdd, set, [list[i]]);
  return { set, size };
}

/**
 * Toggles a child id and returns the new selection in section reading order.
 * @param {Section} section @param {readonly string[]} ids @param {string} id
 * @returns {string[]}
 */
export function toggleSelection(section, ids, id) {
  const r = reader(), { set } = setOf(r.listOf(ids) ?? []), had = apply(setHas, set, [id]);
  const order = r.orderOf(section), out = [];
  for (let i = 0; i < order.length; i++) {
    if (order[i] === id ? !had : apply(setHas, set, [order[i]])) push(out, order[i]);
  }
  return out;
}

// Rectangle edges in the same axis order as an Area.
const boxEdges = (x, y, width, height) => [y, x, y + height, x + width];

/**
 * Finds placed children with positive overlap on both axes, in reading order. Either drag direction works.
 * Pixel boxes require a snapshot: x uses its column offsets and y is relative to the grid top.
 * @param {Section} section @param {string} frame @param {Area | Box} rect
 * @param {FrameOptions & { snapshot?: Snapshot }} [options]
 * @returns {string[]}
 */
export function selectInRect(section, frame, rect, options) {
  const r = reader(), m = r.field(options, 'snapshot');
  const f = r.frameOf(section, frame, r.field(options, 'derived')), pixels = !isList(rect);
  if (!f || !f.places || (pixels && !m)) return [];
  const g = pixels ? m : null, side = (key) => num(r.field(rect, key));
  const b = pixels ? boxEdges(side('x'), side('y'), side('width'), side('height')) : four(r.listOf(rect) ?? []);
  const top = min(b[0], b[2]), left = min(b[1], b[3]), bottom = max(b[0], b[2]), right = max(b[1], b[3]);
  const pitch = num(r.field(g, 'pitch')), rg = num(r.field(g, 'rg'));
  const starts = r.listOf(r.field(g, 'colStart')), ends = r.listOf(r.field(g, 'colEnd'));
  const order = r.orderOf(section), out = [];
  for (let i = 0; i < order.length; i++) {
    const a = r.areaOf(f.places, order[i]), x = a && at(starts, a[1] - 1);
    const e = !a || !pixels ? a : boxEdges(x, (a[0] - 1) * pitch, at(ends, a[3] - 2) - x, (a[2] - a[0]) * pitch - rg);
    if (e && max(top, e[0]) < min(bottom, e[2]) && max(left, e[1]) < min(right, e[3])) push(out, order[i]);
  }
  return out;
}

// The whole group in reading order. If a member has no place in this frame, there is no group to arrange.
function groupOf(r, section, frame, ids, derived) {
  const f = r.frameOf(section, frame, derived), list = r.listOf(ids);
  if (!f || !f.places || !list || !list.length) return null;
  let { set, size } = setOf(list);
  const members = [], bounds = /** @type {Area} */ ([Infinity, Infinity, -Infinity, -Infinity]);
  const order = r.orderOf(section);
  for (let i = 0; i < order.length; i++) {
    if (!apply(setDelete, set, [order[i]])) continue;
    const area = r.areaOf(f.places, order[i]);
    if (!area) return null;
    size--;
    push(members, { id: order[i], area });
    for (let k = 0; k < 4; k++) put(bounds, k, (k < 2 ? min : max)(bounds[k], area[k]));
  }
  return size ? null : { members, bounds, cols: f.cols, section: r.field(section, 'id'), frame, r,
    derived: f.pinned ? undefined : derived };
}

// A batch for one history gesture. Only its first op carries the boxes that pin a derived frame, copied as own data;
// boxes that cannot be read as data make no batch.
function placeBatch({ members, section, frame, derived, r }, deltaFor) {
  const ops = [];
  for (let i = 0; i < members.length; i++) {
    const { id, area } = members[i], delta = deltaFor(area), dr = delta[0], dc = delta[1];
    if (!dr && !dc) continue;
    push(ops, { op: 'place', section, frame, id, area: [area[0] + dr, area[1] + dc, area[2] + dr, area[3] + dc] });
  }
  try {
    if (ops.length && derived) put(ops[0], 'derived', r.copy(derived));
  } catch {
    return [];
  }
  return ops;
}

/**
 * Grid lines enclosing the selection, or null if the group is empty or a member has no place.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids @param {FrameOptions} [options]
 * @returns {Area | null}
 */
export function groupBounds(section, frame, ids, options) {
  const r = reader();
  return groupOf(r, section, frame, ids, r.field(options, 'derived'))?.bounds ?? null;
}

/**
 * Clamps one integer delta against the group's bounds and moves every member by that delta.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {[number, number]} delta row and column steps @param {FrameOptions} [options]
 * @returns {PlaceOp[]}
 */
export function planGroupMove(section, frame, ids, delta, options) {
  const r = reader(), derived = r.field(options, 'derived'), steps = r.listOf(delta);
  const rows = at(steps, 0), cols = at(steps, 1);
  if (!isInteger(rows) || !isInteger(cols)) return [];
  const group = groupOf(r, section, frame, ids, derived);
  if (!group) return [];
  const b = group.bounds, dr = max(rows, 1 - b[0]), dc = min(max(cols, 1 - b[1]), group.cols + 1 - b[3]);
  return placeBatch(group, () => [dr, dc]);
}

/**
 * Moves each member's named edge to the original group edge, keeping its size and cross-axis position.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {'top' | 'left' | 'bottom' | 'right'} edge @param {FrameOptions} [options]
 * @returns {PlaceOp[]}
 */
export function planGroupAlign(section, frame, ids, edge, options) {
  const r = reader(), derived = r.field(options, 'derived');
  if (typeof edge !== 'string' || !hasOwn(EDGE_INDEX, edge)) return [];
  const group = groupOf(r, section, frame, ids, derived);
  if (!group) return [];
  const index = EDGE_INDEX[edge], target = group.bounds[index], horizontal = edge === 'left' || edge === 'right';
  return placeBatch(group, (area) => {
    const step = target - area[index];
    return horizontal ? [0, step] : [step, 0];
  });
}
