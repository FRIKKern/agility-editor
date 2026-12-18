import { frameAt, isPinned } from '../../model/place.js';
import { applyOp } from '../../ops/place.js';
import { groupBounds, planGroupMove } from '../selection.js';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../model/types.js').Place} Place */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {ReturnType<typeof import('../../history/stack.js').createStack>} History */
/** @typedef {import('../../history/stack.js').Step} Step */
/** @typedef {{ frame: string, ids: readonly string[] }} Target */
/** @typedef {{ key: string, shiftKey?: boolean, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean }} Key */
/** @typedef {(section: Section, frame: string) => Record<string, Place> | null | undefined} Boxes */
/** @typedef {{ derived?: Record<string, Place> }} FrameOptions */
/** @typedef {[number, number]} Delta */
/** @typedef {{ section: Section, ops: PlaceOp[], signal: 'lift' | 'drop' | 'cancel' | null,
 *   steps: Step[], handled: boolean }} Press */
/** @typedef {{ frame: string, ids: string[] }} Held */

// Own data only, via built-ins saved at load; a key event or history may also inherit from a class, never Object.
const R = Reflect, call = R.apply, make = R.construct, TypeErr = TypeError, OBJECT = Object.prototype;
const fn = (/** @type {Function} */ f) => (/** @type {any[]} */ ...a) => call(f, undefined, a);
const describe = fn(R.getOwnPropertyDescriptor), define = fn(R.defineProperty), keysOf = fn(R.ownKeys);
const protoOf = fn(R.getPrototypeOf), hasOwn = fn(Object.hasOwn), isArray = fn(Array.isArray);
const isInteger = fn(Number.isInteger), isSafe = fn(Number.isSafeInteger), toNumber = fn(Number), toText = fn(String);
const NONE = { __proto__: null };

const fail = () => { throw make(TypeErr, ['A group key lift reads plain data only.']); };
/** @type {<T>(f: () => T) => T} */
const guard = (f) => { try { return f(); } catch { return fail(); } };
const isObject = (v) => (typeof v === 'object' && v !== null) || typeof v === 'function';
const has = (l, x) => { for (let i = 0; i < l.length; i += 1) if (l[i] === x) return true; return false; };
const put = (o, k, value) => define(o, k, { __proto__: null, value, writable: 1, enumerable: 1, configurable: 1 });

/** @returns {any} */
function own(o, k) {
  const d = isObject(o) ? guard(() => describe(o, k)) : undefined;
  return d && hasOwn(d, 'value') ? d.value : undefined;
}

/** Own or class member; only an inherited getter runs. @returns {any} */
function field(o, k) {
  for (let at = o, n = 0; isObject(at) && at !== OBJECT && n < 32; n += 1) {
    const d = guard(() => describe(at, k));
    if (d) return hasOwn(d, 'value') ? d.value : at === o || typeof d.get !== 'function' ? undefined
      : guard(() => call(d.get, o, []));
    at = guard(() => protoOf(at));
  }
}

/** A copy of a dense list with no key past its length, or null. @returns {any[] | null} */
function list(v) {
  if (!guard(() => isArray(v))) return null;
  const n = own(v, 'length'), keys = guard(() => keysOf(v));
  if (!isSafe(n) || n < 0 || n > 2 ** 32 - 1 || keys.length !== n + 1) return null;
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i], at = typeof k === 'string' && k !== 'length' ? toNumber(k) : -1;
    if (k !== 'length' && (!isSafe(at) || at < 0 || at >= n || toText(at) !== k)) return null;
  }
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const d = guard(() => describe(v, i));
    if (!d || !hasOwn(d, 'value')) return null;
    put(out, i, d.value);
  }
  return out;
}

/** A copy without getters, cycles or functions, or NONE. @returns {any} */
function copy(v, up) {
  if (!isObject(v)) return v;
  if (typeof v === 'function' || up.length > 32 || has(up, v)) return NONE;
  put(up, up.length, v);
  const items = guard(() => isArray(v)) ? list(v) ?? NONE : null, keys = items ? null : guard(() => keysOf(v));
  if (items === NONE) return NONE;
  const out = items ? [] : {};
  for (let i = 0, n = (items ?? keys).length; i < n; i += 1) {
    const key = items ? i : keys[i], d = items ? { value: items[i] } : guard(() => describe(v, key));
    if (!d || typeof key === 'symbol' || !(items || d.enumerable)) continue;
    const value = hasOwn(d, 'value') ? copy(d.value, up) : NONE;
    if (value === NONE) return NONE;
    put(out, key, value);
  }
  up.length -= 1;
  return out;
}

/** A target's frame and distinct ids, or null. @returns {Held | null} */
function readTarget(target) {
  const frame = own(target, 'frame'), raw = list(own(target, 'ids')), ids = [];
  if (typeof frame !== 'string' || !raw || !raw.length) return null;
  for (let i = 0; i < raw.length; i += 1) {
    if (typeof raw[i] !== 'string') return null;
    if (!has(ids, raw[i])) put(ids, ids.length, raw[i]);
  }
  return { frame, ids };
}

/** @type {Record<string, Delta>} */
const STEP = { __proto__: null, ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
const stepOf = (key) => typeof key === 'string' && hasOwn(STEP, key) ? STEP[key] : null;

/** Boxes, or null on an unusable area. @param {Section} section @param {Held} t @returns {FrameOptions | null} */
function frameOptions(section, t, boxes) {
  const frame = frameAt(section, t.frame), cols = own(frame, 'cols');
  if (!isObject(frame) || !isInteger(cols) || cols < 1) return null;
  let derived;
  if (!isPinned(frame) && typeof boxes === 'function') {
    derived = copy(boxes(section, t.frame) ?? undefined, []);
    if (derived === NONE) return null;
  }
  const places = own(frame, 'places') ?? derived;
  for (let i = 0; i < t.ids.length; i += 1) {
    const a = list(own(own(places, t.ids[i]), 'area')) ?? [];
    if (a.length !== 4 || !isInteger(a[0]) || !isInteger(a[1]) || !isInteger(a[2]) || !isInteger(a[3]) ||
      a[0] < 1 || a[1] < 1 || a[2] <= a[0] || a[3] <= a[1] || a[3] > cols + 1) return null;
  }
  return { derived };
}

/** @param {Section} section @param {Held} t @param {Delta} d @param {FrameOptions} o @returns {PlaceOp[]} */
const plan = (section, t, d, o) => list(planGroupMove(section, t.frame, list(t.ids), [d[0], d[1]], o)) ?? [];

/** @param {Section} section @param {Held | null} t @param {Delta | null} step */
function opsFor(section, t, step, boxes) {
  const options = t && step && frameOptions(section, t, boxes);
  return options ? plan(section, t, step, options) : [];
}

/** One arrow's Seam 2 batch. The union hits a wall as a unit, preserving all offsets and sizes.
 * @param {Section} section @param {Target | null} target @param {Key} ev @param {Boxes} [boxes]
 * @returns {PlaceOp[]}
 */
export function groupPlaceOps(section, target, ev, boxes) {
  const step = stepOf(field(ev, 'key'));
  return opsFor(section, step && readTarget(target), step, boxes);
}

/** @returns {Press} */
const result = (section, handled = true, signal = null, ops = [], steps = []) =>
  ({ section, ops, signal, steps, handled });

/** @returns {any} */
const invoke = (o, k, args, f = field(o, k)) => typeof f === 'function' ? call(f, o, args) : fail();

/** Keyboard model for one editor. Use the returned section for the next key.
 * While lifted, the captured selection owns the arrows until drop or cancel.
 * @param {{ history: History, apply?: typeof applyOp, boxes?: Boxes }} fx
 */
export function createGroupKeyLift(fx) {
  const history = own(fx, 'history'), applied = own(fx, 'apply'), boxes = own(fx, 'boxes');
  const apply = applied === undefined ? applyOp : applied, isOpen = () => invoke(history, 'isOpen', []);
  /** @type {{ before: Section, target: Held, options: FrameOptions, delta: Delta } | null} */ let lift = null;

  /** @param {Section} section @param {Held | null} t @param {PlaceOp[]} ops @param {Press['signal']} [signal] */
  function commit(section, t, ops, signal = null) {
    if (!ops.length) return result(section, true, signal);
    const selection = { section: own(section, 'id'), ids: list(t.ids) };
    const done = invoke(history, 'gesture', [section, 'Moved selected blocks', ops,
      { before: selection, after: selection }]), step = own(done, 'step');
    return result(own(done, 'section'), true, signal, ops, step ? [step] : []);
  }

  return {
    /** @param {Section} section @param {Target | null} target @param {Key} ev @returns {Press} */
    press(section, target, ev) {
      const key = field(ev, 'key'), step = stepOf(key);
      const modified = !!(field(ev, 'altKey') || field(ev, 'ctrlKey') || field(ev, 'metaKey'));
      const plain = !modified && !field(ev, 'shiftKey');
      if (lift) {
        const { before, target: held, options, delta } = lift;
        if (own(section, 'id') !== own(before, 'id')) return result(section, false);
        if (plain && key === 'Escape') {
          lift = null;
          return result(before, true, 'cancel');
        }
        if (isOpen()) return result(section, false);
        if (plain && (key === ' ' || key === 'Enter')) {
          const dropped = commit(before, held, plan(before, held, delta, options), 'drop');
          lift = null;
          return dropped;
        }
        if (!step || modified) return result(section, false);
        const ops = opsFor(section, held, step, () => options.derived);
        if (!ops.length) return result(section);
        let preview = section;
        for (let i = 0; i < ops.length; i += 1) preview = own(call(apply, undefined, [preview, ops[i]]), 'section');
        delta[0] += step[0];
        delta[1] += step[1];
        return result(preview, true, null, ops);
      }

      if (!target || isOpen()) return result(section, false);
      const t = (step && !modified) || (plain && key === ' ') ? readTarget(target) : null;
      if (step && !modified) return commit(section, t, opsFor(section, t, step, boxes));
      const options = plain && key === ' ' && t && frameOptions(section, t, boxes);
      if (!options || !groupBounds(section, t.frame, list(t.ids), options)) return result(section, false);
      lift = { before: section, target: t, options: { derived: copy(options.derived, []) }, delta: [0, 0] };
      return result(section, true, 'lift');
    },
    lifted: () => lift ? { frame: lift.target.frame, ids: list(lift.target.ids) } : null,
  };
}
