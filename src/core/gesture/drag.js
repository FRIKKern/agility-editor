// Shared by the canvas and gesture replay. Alt is sampled at press, Shift on each move.
// The ids, the pointer's alt, a drag state, the section's blocks and places and every block or focal copied are read
// as own data: a getter never runs, an inherited key is none, and a list with a hole, an accessor or a length that is
// no array length, an accessor field, a revoked proxy or a trap that throws refuses the drag with a fresh TypeError
// made here, never the getter's or the trap's own error. Copies are made from own enumerable data and every array
// and object here is filled by definition, so no setter on a prototype fires. Each built-in is taken once, at load.
import { dropCopies } from './drag-copy.js';
import { startMove, updateMove, endMove } from './move.js';
import { startGroupMove, updateGroupMove, dropGroupOps } from './group-move.js';

export { DRAG_COPY_LABEL } from './drag-copy.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, SavedTypeError = TypeError;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const MAX_LENGTH = 2 ** 32 - 1, DEPTH = 256, UNREADABLE = 'The drag cannot read its blocks, places or state';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../model/types.js').Place} Place */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../../ops/insert-after.js').InsertAfterOp | PlaceOp} DragOp */
/** @typedef {import('./move.js').Pointer & { alt?: boolean }} Pointer */
/** @typedef {NonNullable<ReturnType<typeof startDrag>>} Drag */

const refused = () => construct(SavedTypeError, [UNREADABLE]);
const isObject = (/** @type {unknown} */ v) => v !== null && (typeof v === 'object' || typeof v === 'function');

/** Sets key past any setter. @param {object} on @param {PropertyKey} key @param {unknown} value */
function put(on, key, value) {
  define(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true, writable: true,
    configurable: true }));
}

/** An own property's descriptor, data only, or undefined. @param {object} on @param {PropertyKey} key */
function field(on, key) {
  let found;
  try {
    found = describe(on, key);
  } catch {
    throw refused();
  }
  if (found !== undefined && !hasOwn(found, 'value')) throw refused();
  return found;
}

/** An own data value, or undefined. @param {unknown} on @param {PropertyKey} key */
const own = (on, key) => (isObject(on) ? field(/** @type {object} */ (on), key)?.value : undefined);

/** @param {object} on @returns {PropertyKey[]} */
function keysOf(on) {
  try {
    return ownKeys(on);
  } catch {
    throw refused();
  }
}

/** @param {unknown} v */
function listy(v) {
  try {
    return isArray(v);
  } catch {
    throw refused();
  }
}

/** A fresh copy of an array's own data items: no hole, no accessor, a true array length. @param {unknown} list
 * @returns {unknown[]} */
function listOf(list) {
  if (!listy(list)) throw refused();
  const length = own(list, 'length'), keys = keysOf(/** @type {object} */ (list));
  if (!isSafeInteger(length) || length < 0 || length > MAX_LENGTH) throw refused();
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], n = typeof key === 'string' ? +key : -1;
    if (isSafeInteger(n) && n >= 0 && n < length && '' + n === key) count++;
  }
  if (count !== length) throw refused();
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < length; i++) {
    const item = field(/** @type {object} */ (list), '' + i);
    if (item === undefined) throw refused();
    put(out, i, item.value);
  }
  return out;
}

/** Own enumerable data fields onto a fresh object, as spread copies them. @param {unknown} from @returns {any} */
function fieldsOf(from) {
  const out = {};
  if (!isObject(from)) return out;
  const keys = keysOf(/** @type {object} */ (from));
  for (let i = 0; i < keys.length; i++) {
    const found = field(/** @type {object} */ (from), keys[i]);
    if (found !== undefined && found.enumerable === true) put(out, keys[i], found.value);
  }
  return out;
}

/** A deep copy of own enumerable data, shared parts and cycles kept. @param {unknown} v
 * @param {Map<object, unknown>} done @param {number} depth @returns {any} */
function copyOf(v, done, depth) {
  if (typeof v === 'function' || typeof v === 'symbol' || depth > DEPTH) throw refused();
  if (v === null || typeof v !== 'object') return v;
  if (apply(mapHas, done, [v])) return apply(mapGet, done, [v]);
  const list = listy(v) ? listOf(v) : null, keys = list === null ? keysOf(v) : [];
  /** @type {any} */ const out = list === null ? {} : [];
  apply(mapSet, done, [v, out]);
  for (let i = 0; list !== null && i < list.length; i++) put(out, i, copyOf(list[i], done, depth + 1));
  for (let i = 0; i < keys.length; i++) {
    const found = typeof keys[i] === 'string' ? field(v, keys[i]) : undefined;
    if (found !== undefined && found.enumerable === true) put(out, keys[i], copyOf(found.value, done, depth + 1));
  }
  return out;
}

/** A copy of the state with its copy flag. @param {unknown} state @param {boolean} copy */
function withCopy(state, copy) {
  const out = fieldsOf(state);
  put(out, 'copy', copy);
  return out;
}

/** Whether the state is a group's: an own `members`, never an inherited one. @param {unknown} state */
function isGroup(state) {
  if (!isObject(state)) throw refused();
  return field(/** @type {object} */ (state), 'members') !== undefined;
}

/**
 * @param {Section} section @param {string} frame @param {string[]} ids @param {Pointer} point
 * @param {import('../../geometry/snapshot.js').Snapshot} grid @param {{ derived?: Record<string, Place> }} [options]
 */
export function startDrag(section, frame, ids, point, grid, options = {}) {
  const list = listOf(ids);
  if (list.length === 0) return null;
  const state = list.length === 1 ? startMove(section, frame, /** @type {string} */ (list[0]), point, grid, options)
    : startGroupMove(section, frame, /** @type {string[]} */ (list), point, grid, options);
  return state && withCopy(state, !!own(point, 'alt'));
}

/** @param {Drag} state @param {Pointer} point @returns {Drag} */
export function updateDrag(state, point) {
  const next = isGroup(state) ? updateGroupMove(/** @type {any} */ (state), point)
    : updateMove(/** @type {any} */ (state), point);
  return withCopy(next, !!own(state, 'copy'));
}

/** Each place's own z (a number, else 0) and focal, by id, and the front z. @param {unknown} places */
function spotsOf(places) {
  const spots = new SavedMap(), keys = isObject(places) ? keysOf(/** @type {object} */ (places)) : [];
  let front = 0;
  for (let i = 0; i < keys.length; i++) {
    const found = typeof keys[i] === 'string' ? field(/** @type {object} */ (places), keys[i]) : undefined;
    if (found === undefined || found.enumerable !== true) continue;
    const z = own(found.value, 'z'), spot = { __proto__: null, z: typeof z === 'number' && z === z ? z : 0,
      focal: own(found.value, 'focal') };
    if (spot.z > front) front = spot.z;
    apply(mapSet, spots, [keys[i], spot]);
  }
  return { spots, front };
}

/** @param {Section} section @param {Drag} state @returns {DragOp[]} */
export function dropDragOps(section, state) {
  let moves;
  if (isGroup(state)) moves = dropGroupOps(/** @type {any} */ (state));
  else {
    const op = endMove(/** @type {any} */ (state));
    moves = op === null ? [] : [op];
  }
  if (!own(state, 'copy')) return moves;
  const list = listOf(moves), count = list.length;
  if (count === 0) return moves;
  const frame = own(list[0], 'frame'), sid = own(section, 'id');
  const stored = own(own(own(section, 'layout'), 'frames'), /** @type {string} */ (frame));
  const { spots, front } = spotsOf(own(stored, 'places') ?? own(list[0], 'derived'));
  const zOf = (/** @type {unknown} */ id) => apply(mapGet, spots, [id])?.z ?? 0;
  // Copy in reading order but keep the group's internal paint order in front of the originals: a stable sort by z.
  /** @type {{ id: unknown, z: number, move: unknown }[]} */ const stacked = [];
  for (let i = 0; i < count; i++) {
    const id = own(list[i], 'id'), z = zOf(id);
    let at = i;
    while (at > 0 && stacked[at - 1].z > z) put(stacked, at, stacked[--at]);
    put(stacked, at, { __proto__: null, id, z, move: list[i] });
  }
  const byId = new SavedMap();
  for (let i = 0; i < count; i++) {
    const move = fieldsOf(stacked[i].move);
    put(move, 'z', front + i + 1);
    apply(mapSet, byId, [stacked[i].id, move]);
  }
  const blocks = new SavedMap(), all = listOf(own(section, 'blocks'));
  for (let i = 0; i < all.length; i++) apply(mapSet, blocks, [own(all[i], 'id'), all[i]]);
  /** @type {{ id: unknown, target: unknown }[]} */ const targets = [];
  for (let i = 0; i < count; i++) put(targets, i, { id: own(list[i], 'id'), target: own(list[i], 'area') });
  /** @type {DragOp[]} */
  const ops = [];
  dropCopies(/** @type {string} */ (sid), /** @type {any} */ (targets), {
    copy(id) {
      const stem = `${id}-copy`;
      let cid = stem;
      for (let i = 2; apply(mapHas, blocks, [cid]); i++) cid = `${stem}-${i}`;
      const block = fieldsOf(copyOf(apply(mapGet, blocks, [id]), new SavedMap(), 0));
      put(block, 'id', cid);
      apply(mapSet, blocks, [cid, block]);
      apply(mapSet, byId, [cid, apply(mapGet, byId, [id])]);
      put(ops, ops.length, { op: 'insert-after', section: sid, afterId: id, block });
      return cid;
    },
    place(id, area) {
      const source = apply(mapGet, byId, [id]), op = fieldsOf(source);
      const focal = apply(mapGet, spots, [own(source, 'id')])?.focal;
      put(op, 'id', id);
      put(op, 'area', area);
      if (focal) put(op, 'focal', copyOf(focal, new SavedMap(), 0));
      put(ops, ops.length, op);
    },
  });
  return ops;
}
