// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/key-lift.js
// Adapted: no DOM and no listeners (the canvas binds keys later), effects injected, and a lifted run is one src/history
// transaction in place of Fluid Editor's commit and holding(). The caller hands in each key with the section and the
// selected block; it gets back the section after it, the place op to send, and a lift, drop or cancel signal.
// Arrows move the selected block one cell; Shift+arrows resize it from its far edge (right or bottom). Both stop at
// the frame's edges: column lines 1..cols + 1, row line >= 1. Not lifted, each arrow is one undo step. Space lifts the
// block: arrows then move it with no step, Space or Enter drops the run as ONE step, and Escape gives back the section
// as it was lifted with no step. Any other key, or a key on another block, drops it first and then goes on.
// What it says names the block by type and words, as the editor's History does.

import { blockName } from '../../model/block-name.js';
import { stepName } from '../../model/block-said.js';
import { isPinned } from '../../model/place.js';
import { applyOp } from '../../ops/place.js';

/** @typedef {[number, number, number, number]} Area [rowStart, colStart, rowEnd, colEnd], exclusive ends */
/** @typedef {{ key: string, shiftKey?: boolean, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean }} Key */
/** @typedef {{ frame: string, id: string }} Target the selected block and the frame it is arranged in */
/** @typedef {(section: any, frame: string) => Record<string, { area: number[] }> | null} Boxes */
/**
 * @typedef {{ section: any, op: any, signal: 'lift' | 'drop' | 'cancel' | null, steps: any[], handled: boolean }}
 *   Press section: the section after the key; op: the place op it applied; steps: the undo steps it made
 */

/** [rows, cols] one arrow moves by. */
const STEP = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
const MODS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/** Whether `key` is one of the four arrows. */
export const isArrow = (/** @type {string} */ key) => Object.hasOwn(STEP, key);

/**
 * The area an arrow (or Shift+arrow) takes `area` to in a frame of `cols` columns, or null when it would not change.
 * @param {number[]} area @param {string} key @param {boolean} shift @param {number} cols @returns {Area | null}
 */
export function keyArea(area, key, shift, cols) {
  if (!isArrow(key)) return null;
  const [dr, dc] = STEP[key];
  const [r0, c0, r1, c1] = area;
  /** @type {Area} */ let next;
  if (shift) next = [r0, c0, Math.max(r0 + 1, r1 + dr), Math.min(cols + 1, Math.max(c0 + 1, c1 + dc))];
  else {
    const kr = Math.max(dr, 1 - r0);
    const kc = Math.min(Math.max(dc, 1 - c0), cols + 1 - c1);
    next = [r0 + kr, c0 + kc, r1 + kr, c1 + kc];
  }
  return next.every((v, i) => v === area[i]) ? null : next;
}

/**
 * The place op one key sends for `target`, or null when it sends none (not an arrow, no place, or clamped).
 * A derived frame's boxes come from `boxes` and go in the op, as seam 2 rule 1 asks.
 * @param {any} section @param {Target} target @param {Key} ev @param {Boxes} [boxes]
 */
export function placeOpFor(section, target, ev, boxes) {
  const f = section?.layout?.frames?.[target.frame];
  if (!f || !Number.isInteger(f.cols) || !isArrow(ev.key)) return null;
  const derived = isPinned(f) ? null : boxes?.(section, target.frame) ?? null;
  const places = isPinned(f) ? f.places : derived;
  const area = places?.[target.id]?.area;
  if (!Array.isArray(area)) return null;
  const next = keyArea(area, ev.key, !!ev.shiftKey, f.cols);
  if (!next) return null;
  const op = { op: 'place', frame: target.frame, id: target.id, area: next };
  return derived ? { ...op, derived: structuredClone(derived) } : op;
}

/**
 * The keyboard model for one editor.
 * @typedef {ReturnType<typeof import('../../history/stack.js').createStack>} History
 * @param {{ history: History, apply?: (section: any, op: any) => { section: any, inverse: any }, boxes?: Boxes,
 *   say?: (text: string) => void, getFields?: () => import('../../model/bound-display.js').FieldTitles }} fx
 *   history: the undo history; apply: how an op is applied (the history's own, the arrangement verbs by default);
 *   boxes: a derived frame's boxes; say: what to announce
 */
export function createKeyLift({ history, apply = applyOp, boxes, say = () => {}, getFields }) {
  /** @type {{ sid: string, target: Target, name: string, said: string, before: any, inverses: any[] } | null} */
  let lift = null;
  const nameOf = (section, id) => blockName(section.blocks?.find((b) => b.id === id), undefined, getFields?.());
  const selOf = (sid, t) => ({ section: sid, ids: [t.id] });
  /** @type {(section: any, op: any, signal: Press['signal'], steps: any[], handled: boolean) => Press} */
  const out = (section, op, signal, steps, handled) => ({ section, op, signal, steps, handled });

  /** Drops a lifted run as one undo step. Returns the step, or null when nothing was lifted or nothing moved. */
  const drop = () => {
    if (!lift) return null;
    const { sid, target, name, said, inverses } = lift;
    lift = null;
    history.begin(`Moved ${name} by keyboard`, { selection: selOf(sid, target) });
    for (const inverse of inverses) history.record(inverse);
    const step = history.commit({ selection: selOf(sid, target) });
    say(`Dropped ${said}`);
    return step;
  };

  return {
    /**
     * One key on `section` with `target` selected (null: nothing selected).
     * @param {any} section @param {Target | null} target @param {Key} ev @returns {Press}
     */
    press(section, target, ev) {
      const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
      const steps = [];
      let signal = /** @type {Press['signal']} */ (null);
      if (lift) {
        const same = !!target && section?.id === lift.sid && target.id === lift.target.id
          && target.frame === lift.target.frame;
        if (same && plain && (ev.key === ' ' || ev.key === 'Enter')) return out(section, null, 'drop', [drop()], true);
        if (same && plain && ev.key === 'Escape') {
          const { before, said } = lift;
          lift = null;
          say(`${said} put back`);
          return out(before, null, 'cancel', [], true);
        }
        if (same && isArrow(ev.key) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
          const op = placeOpFor(section, target, ev, boxes);
          if (!op) return out(section, null, null, [], true);
          const r = apply(section, op);
          lift.inverses.push(r.inverse);
          return out(r.section, op, null, [], true);
        }
        if (MODS.has(ev.key)) return out(section, null, null, [], false);
        steps.push(drop());
        signal = 'drop';
      }
      const keep = steps.filter(Boolean);
      if (!target || history.isOpen()) return out(section, null, signal, keep, false);
      if (isArrow(ev.key) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        const op = placeOpFor(section, target, ev, boxes);
        if (!op) return out(section, null, signal, keep, true);
        const sel = selOf(section.id, target);
        const name = nameOf(section, target.id);
        const label = `${ev.shiftKey ? 'Resized' : 'Moved'} ${name}`;
        const r = history.gesture(section, label, [op], { before: sel, after: sel });
        return out(r.section, op, signal, [...keep, r.step].filter(Boolean), true);
      }
      if (plain && ev.key === ' ') {
        const name = nameOf(section, target.id);
        const said = stepName(section.blocks?.find((b) => b.id === target.id), undefined, getFields?.());
        lift = { sid: section.id, target: { ...target }, name, said, before: section, inverses: [] };
        say(`Lifted ${said}. Arrows move, Space drops, Escape puts back`);
        return out(section, null, 'lift', keep, true);
      }
      return out(section, null, signal, keep, false);
    },
    /** Drops a lifted run (a pointer press does this first). Returns its step or null. */
    drop,
    /** The block lifted now, or null. */
    lifted: () => (lift ? { ...lift.target } : null),
  };
}
