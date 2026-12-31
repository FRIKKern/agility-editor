// The keys held with Alt: one row of presses is shown as it goes, and stored as one step when Alt is let go.
import { resolvePlaces } from '../canvas/grid.js';
import { isArrow } from '../core/keys/lift.js';
import { applyOp } from '../ops/place.js';
import { closeGestureRows } from './commit.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('./keyboard.js').Key} Key */

export const MODIFIERS = new Set(['Shift', 'Meta', 'Control', 'Alt', 'AltGraph', 'CapsLock']);

// A direct keyboard gesture previews the open grid, like a Space lift, until the chord ends.
export const KEY_IDLE_MS = 600;

/** @param {Key} ev */
export function keyChord(ev) {
  if (!ev.altKey || !isArrow(ev.key) || ev.metaKey || ev.ctrlKey) return null;
  return ev.shiftKey ? 'resize' : 'move';
}

/** @param {() => void} finish */
export function createKeyRun(finish) {
  /** @type {Section | null} */ let preview = null;
  /** @type {Map<string, PlaceOp>} */ const plan = new Map();
  /** @type {ReturnType<typeof keyChord>} */ let chord = null;
  let label = '';
  /** @type {ReturnType<typeof setTimeout>} */ let timer;

  function clear() {
    const active = !!preview;
    clearTimeout(timer);
    preview = null;
    plan.clear();
    return active;
  }

  return {
    get preview() { return preview; },
    /** What the keys that are held move, or ''. */ get label() { return preview ? label : ''; },
    /** @param {Key} ev */
    interrupts: (ev) => !!preview && !MODIFIERS.has(ev.key) && keyChord(ev) !== chord,
    /** @param {Key} ev */
    release(ev) {
      if (preview && ((ev.key === 'Alt' && !ev.altKey)
        || (chord === 'resize' && ev.key === 'Shift' && !ev.shiftKey))) finish();
    },
    clear,
    /** @param {Section} base @param {PlaceOp[]} ops @param {string} name
     * @param {NonNullable<ReturnType<typeof keyChord>>} kind */
    push(base, ops, name, kind) {
      if (ops.length) {
        // The preview closes the rows the move leaves, as the commit will, so the block stays where it is shown.
        const from = preview ?? base, planned = closeGestureRows(from, ops);
        preview = planned.reduce((next, op) => applyOp(next, op).section, from);
        for (const op of planned) {
          const derived = plan.get(op.id)?.derived ?? op.derived;
          plan.set(op.id, derived ? { ...op, derived } : op);
        }
        chord = kind;
        label = name;
      }
      if (preview) {
        clearTimeout(timer);
        timer = setTimeout(finish, KEY_IDLE_MS);
      }
    },
    /** @param {Section} base */
    take(base) {
      if (!preview) return null;
      const start = resolvePlaces(base, plan.values().next().value.frame);
      const ops = [...plan.values()].filter(({ id, area }) => area.some((edge, i) => edge !== start[id]?.area[i]));
      clear();
      return { ops, label, chord };
    },
  };
}
