// Translate a selection as one rectangle on the grid, then drop it as one Seam 2 batch, reading own data only.
import { snapColumn, snapRow } from '../../geometry/snap.js';
import { frameAt, isPinned, validateSection } from '../../model/place.js';
import { dragAxis } from './drag-axis.js';
import { boxOf } from './drop.js';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../model/types.js').Place} Place */
/** @typedef {import('../../model/types.js').Area} Area */
/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('./move.js').Pointer} Pointer */
/** @typedef {{ id: string, offset: Area }} Member */
/**
 * @typedef {Readonly<ReturnType<typeof preview> & { section: string, frame: string, cols: number, grid: Snapshot,
 *   orig: Area, x0: number, y0: number, axis: ReturnType<typeof dragAxis>, derived?: Record<string, Place> }>}
 *   GroupMoveState
 */

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty, TypeErr = TypeError;
const describe = Reflect.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys, isArray = Array.isArray;
const hasOwn = Object.hasOwn, freezeOne = Object.freeze, isFinite = Number.isFinite;
const isSafe = Number.isSafeInteger, min = Math.min, max = Math.max, startsWith = String.prototype.startsWith;
const SetC = Set, setAdd = Set.prototype.add, setHas = Set.prototype.has, setDelete = Set.prototype.delete;

const call = (/** @type {Function} */ fn, /** @type {unknown[]} */ ...args) => apply(fn, undefined, args);
const fail = () => { throw construct(TypeErr, ['not a group move state']); };
const isList = (/** @type {unknown} */ value) => call(isArray, value);
/** Defines data; no setter runs. @param {any} on @param {PropertyKey} key @param {unknown} value */
const set = (on, key, value) =>
  call(define, on, key, { __proto__: null, value, writable: true, enumerable: true, configurable: true });
const put = (/** @type {any[]} */ list, /** @type {unknown} */ value) => set(list, list.length, value);

/** Own data at `key`; an accessor throws. @param {unknown} value @param {PropertyKey} key */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const entry = call(describe, value, key);
  return entry === undefined ? undefined : call(hasOwn, entry, 'value') ? entry.value : fail();
}

/** A copy of plain own data; a getter, hole, extra key, cycle or trap throws. @param {unknown} value
 * @param {Set<unknown>} [path] @returns {any} */
function copy(value, path = construct(SetC, [])) {
  const type = typeof value;
  if (value == null || type === 'string' || type === 'number' || type === 'boolean') return value;
  if (type !== 'object' || apply(setHas, path, [value])) fail();
  apply(setAdd, path, [value]);
  const keys = call(ownKeys, value), list = isList(value), length = list ? own(value, 'length') : 0;
  if (!call(isSafe, length) || length < 0 || length > 0xffffffff) fail();
  /** @type {any} */ const out = list ? [] : {};
  let count = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i], index = typeof key === 'string' ? +key : -1;
    if (list && key !== 'length' && !(`${index}` === key && call(isSafe, index) && index >= 0 && index < length)) {
      fail();
    }
    const entry = call(describe, value, key);
    if (entry === undefined) continue;
    if (!call(hasOwn, entry, 'value')) fail();
    if (typeof key === 'string' && entry.enumerable) count += 1, set(out, key, copy(entry.value, path));
  }
  if (list && count !== length) fail();
  apply(setDelete, path, [value]);
  return out;
}

/** @template {object} T @param {T} value @returns {T} */
function freeze(value) {
  call(freezeOne, value);
  const keys = call(ownKeys, value);
  for (let i = 0; i < keys.length; i += 1) {
    const part = own(value, keys[i]);
    if (part && typeof part === 'object') freeze(part);
  }
  return value;
}
/** @param {any} a @returns {a is Area} */
function isArea(a) {
  let ok = isList(a) && a.length === 4;
  for (let k = 0; ok && k < 4; k += 1) ok = typeof a[k] === 'number';
  return ok;
}

/** A state's own data, copied and checked (a spread copy is one), else a fresh TypeError.
 * @param {unknown} state @returns {GroupMoveState} */
function mine(state) {
  try {
    const s = copy(state), members = own(s, 'members');
    let ok = isArea(own(s, 'orig')) && isArea(own(s, 'target')) && isList(members);
    for (let i = 0; ok && i < members.length; i += 1) {
      ok = isArea(own(members[i], 'offset')) && isArea(own(members[i], 'target'));
    }
    if (ok) return s;
  } catch {}
  return fail();
}

/** @param {Area} a @param {number} rows @param {number} cols @returns {Area} */
const translate = (a, rows, cols) => [a[0] + rows, a[1] + cols, a[2] + rows, a[3] + cols];

/** @param {Snapshot} grid @param {Area} target @param {readonly Member[]} members */
function preview(grid, target, members) {
  /** @type {(Member & { target: Area, ghost: import('./drop.js').Box })[]} */ const out = [];
  for (let i = 0; i < members.length; i += 1) {
    const { id, offset } = members[i], at = translate(offset, target[0], target[1]);
    put(out, { id, offset, target: at, ghost: boxOf(grid, at) });
  }
  return { target, ghost: boxOf(grid, target), members: out };
}

/**
 * Captures the selection in reading order; pointer travel from the press moves the union's snapped edges. An
 * unpinned frame takes the places the view resolved as `derived`.
 * @param {Section} section @param {string} frameName @param {readonly string[]} ids
 * @param {Pointer} point @param {Snapshot} grid @param {{ derived?: Record<string, Place> }} [options]
 * @returns {GroupMoveState | null}
 */
export function startGroupMove(section, frameName, ids, point, grid, options) {
  if (typeof frameName !== 'string') return null;
  try {
    return start(copy(section), frameName, copy(ids), copy(point), copy(grid), own(copy(options), 'derived'));
  } catch {
    return null;
  }
}

/** @param {any} section @param {string} name @param {any} ids @param {any} point @param {any} grid
 * @param {any} derived */
function start(section, name, ids, point, grid, derived) {
  /** @type {Record<string, number>} */ const seen = { __proto__: null };
  const frame = frameAt(section, name), blocks = own(section, 'blocks');
  if (!frame || !isList(ids) || !ids.length || !isList(blocks)) return null;
  for (let i = 0; i < ids.length; i += 1) {
    if (typeof ids[i] !== 'string' || seen[ids[i]]) return null;
    seen[ids[i]] = 1;
  }
  const cols = own(frame, 'cols'), x0 = own(point, 'x'), y0 = own(point, 'y'), pitch = own(grid, 'pitch');
  const colStart = own(grid, 'colStart'), colEnd = own(grid, 'colEnd');
  if (!call(isSafe, cols) || cols < 1 || !isList(colStart) || !isList(colEnd) || cols > colStart.length
    || cols > colEnd.length || !call(isFinite, pitch) || pitch <= 0 || !call(isFinite, x0) || !call(isFinite, y0)
  ) return null;
  const pinned = isPinned(frame), places = pinned ? own(frame, 'places') : derived;
  if (!places || typeof places !== 'object' || isList(places)) return null;
  /** @type {Member[]} */ const members = [];
  /** @type {Area} */ const orig = [Infinity, Infinity, -Infinity, -Infinity];
  /** @type {Record<string, Place>} */ const chosen = {};
  for (let i = 0; i < blocks.length; i += 1) {
    const id = own(blocks[i], 'id');
    if (typeof id !== 'string' || seen[id] !== 1) continue;
    seen[id] = 2;
    const place = own(places, id), area = own(place, 'area');
    if (!isArea(area)) return null;
    for (let k = 0; k < 4; k += 1) orig[k] = call(k < 2 ? min : max, orig[k], area[k]);
    put(members, { id, offset: area });
    set(chosen, id, place);
  }
  if (members.length !== ids.length) return null;
  const layout = { ...own(section, 'layout'), frames: { [name]: { ...frame, places: pinned ? chosen : places } } };
  // Copied, so a finding a setter swallowed is a hole that refuses.
  const findings = copy(validateSection({ ...section, layout }));
  for (let i = 0; i < findings.length; i += 1) {
    const path = own(findings[i], 'path');
    if (typeof path === 'string' && apply(startsWith, path, [`layout.frames.${name}.places`])) return null;
  }
  for (let i = 0; i < members.length; i += 1) members[i].offset = translate(members[i].offset, -orig[0], -orig[1]);
  return freeze({ section: own(section, 'id'), frame: name, cols, grid, orig, x0, y0, axis: null,
    ...preview(grid, orig, members), ...(!pinned && { derived: places }) });
}

/** @param {GroupMoveState} state @param {Pointer} point @returns {GroupMoveState} */
export function updateGroupMove(state, point) {
  const s = mine(state), { cols, grid, orig, members, x0, y0 } = s;
  let x, y, shift;
  try { x = own(point, 'x'), y = own(point, 'y'), shift = own(point, 'shift'); } catch { return state; }
  const dx = typeof x === 'number' ? x - x0 : NaN, dy = typeof y === 'number' ? y - y0 : NaN;
  if (!call(isFinite, dx) || !call(isFinite, dy)) return state;
  const axis = dragAxis(dx, dy, !!shift);
  const top = orig[0], left = orig[1], right = orig[3], width = right - left;
  // The leading edge snaps; both edges stay within the selection's span.
  let col = left;
  if (axis !== 'cols' && dx > 0) col = snapColumn(grid, right, dx, 1 + width, cols + 1) - width;
  if (axis !== 'cols' && dx < 0) col = snapColumn(grid, left, dx, 1, cols + 1 - width);
  const row = axis === 'rows' ? top : call(max, 1, snapRow(grid, top, dy));
  return freeze({ ...s, ...preview(grid, translate(orig, row - top, col - left), members), axis });
}

/** @param {GroupMoveState} state @returns {PlaceOp[]} */
export function dropGroupOps(state) {
  const s = mine(state), { section, frame, orig, target, members } = s, derived = own(s, 'derived');
  if (orig[0] === target[0] && orig[1] === target[1]) return [];
  /** @type {PlaceOp[]} */ const ops = [];
  for (let i = 0; i < members.length; i += 1) {
    const { id, target: at } = members[i];
    const op = { op: 'place', section, frame, id, area: translate(at, 0, 0) };
    put(ops, i === 0 && derived ? { ...op, derived } : op);
  }
  return ops;
}
