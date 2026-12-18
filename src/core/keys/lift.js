// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/key-lift.js
// Adapted: no DOM and no listeners (the canvas binds keys later), effects injected, and a lifted run is one src/history
// transaction in place of Fluid Editor's commit and holding(). The caller hands in each key with the section and the
// selected block; it gets back the section after it, the place op to send, and a lift, drop or cancel signal.
// Arrows move the selected block one cell; Shift+arrows resize it from its far edge (right or bottom). Both stop at
// the frame's edges: column lines 1..cols + 1, row line >= 1. Not lifted, each arrow is one undo step. Space lifts the
// block: arrows then move it with no step, Space or Enter drops the run as ONE step, and Escape gives back the section
// as it was lifted with no step. Any other key, or a key on another block, drops it first and then goes on.
// What it says names the block by type and words, as the editor's History does.
// Each call reads its arguments, and what an effect returns, once as own data through one reader (lift-read.js).

import { blockName } from '../../model/block-name.js';
import { stepName } from '../../model/block-said.js';
import { COMPACT_COLS } from '../../model/place.js';
import { applyOp } from '../../ops/place.js';
import { liftReader, put, unreadable } from './lift-read.js';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../../history/stack.js').Step} Step */
/** @typedef {ReturnType<typeof liftReader>} Reader */
/** @typedef {[number, number, number, number]} Area [rowStart, colStart, rowEnd, colEnd], exclusive ends */
/** @typedef {{ key: string, shiftKey?: boolean, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean }} Key */
/** @typedef {{ frame: string, id: string }} Target the selected block and the frame it is arranged in */
/** @typedef {(section: Section, frame: string) => Record<string, { area: number[] }> | null | undefined} Boxes */
/**
 * @typedef {{ section: Section, op: PlaceOp | null, signal: 'lift' | 'drop' | 'cancel' | null, steps: Step[],
 *   handled: boolean }} Press section: the section after the key; op: the place op it applied; steps: its undo steps
 */

const call = Reflect.apply, hasOwn = Object.hasOwn, isInteger = Number.isInteger, max = Math.max, min = Math.min;

/** [rows, cols] one arrow moves by. */
const STEP = { __proto__: null, ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
const MODS = { __proto__: null, Shift: true, Meta: true, Control: true, Alt: true };

/** The step one arrow takes, or null. @param {unknown} key @returns {number[] | null} */
const stepOf = (key) => typeof key === 'string' && hasOwn(STEP, key) ? STEP[key] : null;

/** Whether `key` is one of the four arrows. */
export const isArrow = (/** @type {unknown} */ key) => stepOf(key) !== null;

/** @param {unknown[]} a @param {number[]} step @param {boolean} shift @param {unknown} cols @returns {Area | null} */
function areaFor(a, step, shift, cols) {
  if (a.length !== 4) return null;
  const r0 = a[0], c0 = a[1], r1 = a[2], c1 = a[3], dr = step[0], dc = step[1];
  if (!isInteger(r0) || !isInteger(c0) || !isInteger(r1) || !isInteger(c1) || !isInteger(cols)) {
    return null;
  }
  const n = /** @type {number} */ (cols), y0 = /** @type {number} */ (r0), x0 = /** @type {number} */ (c0);
  const y1 = /** @type {number} */ (r1), x1 = /** @type {number} */ (c1);
  /** @type {Area} */ let next;
  if (shift) next = [y0, x0, max(y0 + 1, y1 + dr), min(n + 1, max(x0 + 1, x1 + dc))];
  else {
    const kr = max(dr, 1 - y0), kc = min(max(dc, 1 - x0), n + 1 - x1);
    next = [y0 + kr, x0 + kc, y1 + kr, x1 + kc];
  }
  for (let i = 0; i < 4; i++) if (next[i] !== a[i]) return next;
  return null;
}

/**
 * The area an arrow (or Shift+arrow) takes `area` to in a frame of `cols` columns, or null when it would not change.
 * @param {number[]} area @param {string} key @param {boolean} shift @param {number} cols @returns {Area | null}
 */
export function keyArea(area, key, shift, cols) {
  const step = stepOf(key);
  return step && areaFor(liftReader().list(area), step, !!shift, cols);
}

/** The frame `name` as the editor edits it: stored, or the compact frame a wide reference implies (place.js).
 * @param {Reader} read @param {unknown} section @param {string} name */
function frameOf(read, section, name) {
  const frames = read.record(read.record(read.record(section).layout).frames);
  if (hasOwn(frames, name)) return frames[name];
  const implied = name === 'compact' && hasOwn(frames, 'wide') && read.record(frames.wide).ref === true;
  return implied ? { __proto__: null, cols: COMPACT_COLS } : undefined;
}

/** @param {Reader} read @param {unknown} section @param {unknown} target @param {unknown} key @param {boolean} shift
 * @param {unknown} boxes @returns {PlaceOp | null} */
function opFor(read, section, target, key, shift, boxes) {
  const step = stepOf(key), t = read.record(target), name = t.frame, id = t.id;
  if (!step || typeof name !== 'string' || typeof id !== 'string') return null;
  const frame = frameOf(read, section, name);
  if (!frame) return null;
  const f = read.record(frame), stored = f.places;
  if (!isInteger(f.cols)) return null;
  const pinned = typeof stored === 'object' && stored !== null && !read.isList(stored);
  const derived = pinned || typeof boxes !== 'function' ? null : call(boxes, undefined, [section, name]) ?? null;
  const area = read.record(read.record(pinned ? stored : derived)[id]).area;
  if (!read.isList(area)) return null;
  const next = areaFor(read.list(area), step, shift, f.cols);
  if (!next) return null;
  const op = { op: 'place', frame: name, id, area: next };
  if (derived) put(op, 'derived', read.copy(derived));
  return /** @type {PlaceOp} */ (op);
}

/**
 * The place op one key sends for `target`, or null when it sends none (not an arrow, no place, or clamped).
 * A derived frame's boxes come from `boxes` and go in the op, as seam 2 rule 1 asks.
 * @param {Section} section @param {Target} target @param {Key} ev @param {Boxes} [boxes] @returns {PlaceOp | null}
 */
export function placeOpFor(section, target, ev, boxes) {
  const read = liftReader();
  return opFor(read, section, target, read.field(ev, 'key'), !!read.field(ev, 'shiftKey'), boxes);
}

/** Block `id`, copied, or undefined. @param {Reader} read @param {unknown} section @param {unknown} id */
function blockOf(read, section, id) {
  const blocks = read.record(section).blocks;
  const items = read.isList(blocks) ? read.list(blocks) : [];
  for (let i = 0; i < items.length; i++) if (read.record(items[i]).id === id) return read.copy(items[i]);
  return undefined;
}

/**
 * The keyboard model for one editor.
 * @typedef {ReturnType<typeof import('../../history/stack.js').createStack>} History
 * @param {{ history: History, apply?: (section: Section, op: PlaceOp) => { section: Section, inverse: unknown },
 *   boxes?: Boxes, say?: (text: string) => void, getFields?: () => import('../../model/bound-display.js').FieldTitles
 *   }} fx history: the undo history; apply: how an op is applied (the arrangement verbs by default);
 *   boxes: a derived frame's boxes; say: what to announce
 */
export function createKeyLift(fx) {
  const made = liftReader(), o = made.record(fx), history = o.history, h = made.record(history);
  const apply = o.apply === undefined ? applyOp : o.apply, boxes = o.boxes, say = o.say, getFields = o.getFields;
  /** @param {string} name @param {unknown[]} args @returns {unknown} */
  const invoke = (name, args) => typeof h[name] === 'function' ? call(h[name], history, args) : fail();
  const fail = () => { throw unreadable(); };
  const fields = () => typeof getFields === 'function' ? call(getFields, undefined, []) : undefined;
  /** @param {string} text */
  const tell = (text) => { if (typeof say === 'function') call(say, undefined, [text]); };
  /** @type {{ sid: unknown, target: Target, name: string, said: string, before: Section, inverses: unknown[] } | null}
   */
  let lift = null;
  const selOf = (/** @type {unknown} */ sid, /** @type {Target} */ t) => ({ section: sid, ids: [t.id] });
  /** @returns {Press} */
  const out = (section, op, signal, steps, handled) => ({ section, op, signal, steps, handled });

  /** Drops a lifted run as one undo step. Returns the step, or null when nothing was lifted or nothing moved.
   * @returns {Step | null} */
  const drop = () => {
    if (!lift) return null;
    const { sid, target, name, said, inverses } = lift;
    lift = null;
    invoke('begin', [`Moved ${name} by keyboard`, { selection: selOf(sid, target) }]);
    for (let i = 0; i < inverses.length; i++) invoke('record', [inverses[i]]);
    const step = /** @type {Step | null} */ (invoke('commit', [{ selection: selOf(sid, target) }]));
    tell(`Dropped ${said}`);
    return step;
  };

  return {
    /**
     * One key on `section` with `target` selected (null: nothing selected).
     * @param {Section} section @param {Target | null} target @param {Key} ev @returns {Press}
     */
    press(section, target, ev) {
      const read = liftReader(), key = read.field(ev, 'key'), shift = !!read.field(ev, 'shiftKey');
      const chord = !!read.field(ev, 'metaKey') || !!read.field(ev, 'ctrlKey') || !!read.field(ev, 'altKey');
      const plain = !shift && !chord, sid = read.record(section).id, t = read.record(target);
      /** @type {Step[]} */ const steps = [];
      let signal = /** @type {Press['signal']} */ (null);
      if (lift) {
        const same = !!target && sid === lift.sid && t.id === lift.target.id && t.frame === lift.target.frame;
        if (same && plain && (key === ' ' || key === 'Enter')) return out(section, null, 'drop', [drop()], true);
        if (same && plain && key === 'Escape') {
          const { before, said } = lift;
          lift = null;
          tell(`${said} put back`);
          return out(before, null, 'cancel', [], true);
        }
        if (same && isArrow(key) && !chord) {
          const op = opFor(read, section, target, key, shift, boxes);
          if (!op) return out(section, null, null, [], true);
          const r = read.record(typeof apply === 'function' ? call(apply, undefined, [section, op]) : fail());
          put(lift.inverses, lift.inverses.length, r.inverse);
          return out(/** @type {Section} */ (r.section), op, null, [], true);
        }
        if (typeof key === 'string' && hasOwn(MODS, key)) return out(section, null, null, [], false);
        const step = drop();
        if (step) put(steps, steps.length, step);
        signal = 'drop';
      }
      if (!target || invoke('isOpen', [])) return out(section, null, signal, steps, false);
      if (isArrow(key) && !chord) {
        const op = opFor(read, section, target, key, shift, boxes);
        if (!op) return out(section, null, signal, steps, true);
        const sel = selOf(sid, /** @type {Target} */ (t));
        const name = blockName(blockOf(read, section, t.id), undefined, fields());
        const label = `${shift ? 'Resized' : 'Moved'} ${name}`;
        const r = read.record(invoke('gesture', [section, label, [op], { before: sel, after: sel }]));
        if (r.step) put(steps, steps.length, r.step);
        return out(/** @type {Section} */ (r.section), op, signal, steps, true);
      }
      if (plain && key === ' ') {
        const block = blockOf(read, section, t.id), name = blockName(block, undefined, fields());
        const said = stepName(block, undefined, fields());
        const held = /** @type {Target} */ ({ frame: t.frame, id: t.id });
        lift = { sid, target: held, name, said, before: section, inverses: [] };
        tell(`Lifted ${said}. Arrows move, Space drops, Escape puts back`);
        return out(section, null, 'lift', steps, true);
      }
      return out(section, null, signal, steps, false);
    },
    /** Drops a lifted run (a pointer press does this first). Returns its step or null. */
    drop,
    /** The block lifted now, or null. */
    lifted: () => (lift ? { frame: lift.target.frame, id: lift.target.id } : null),
  };
}
