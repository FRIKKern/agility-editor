import { partName } from '../canvas/article-said.js';
import { newlyCovered, refusal, resized } from '../canvas/covered.js';
import { resolvePlaces } from '../canvas/grid.js';
import { stepRows } from '../canvas/row-flow.js';
import { createGroupKeyLift, groupPlaceOps } from '../core/keys/group-lift.js';
import { createKeyLift, isArrow, placeOpFor } from '../core/keys/lift.js';
import { createStack } from '../history/stack.js';
import { stepName } from '../model/block-said.js';
import { applyOp } from '../ops/place.js';
import { closeGestureRows, collapseLiftOps } from './commit.js';
import { landingSaid, moveSaid, stuckSaid, unmoved } from './move-said.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {Parameters<ReturnType<typeof createGroupKeyLift>['press']>[2]} Key */

const GROUP_LABEL = 'Moved selected blocks';
const LIFT_KEYS = 'Arrows move, Space drops, Escape puts back';
const MODIFIERS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/** @param {Key} ev */
export function keyFlags({ key, shiftKey, metaKey, ctrlKey, altKey }) {
  const command = metaKey || ctrlKey || altKey;
  return { plain: !shiftKey && !command, arrow: isArrow(key) && !command, modifier: MODIFIERS.has(key) };
}

/** `section` once `ops` apply and the rows they leave empty close, as the editor commits a move or a drop.
 * @param {Section} section @param {PlaceOp[]} ops */
const landed = (section, ops) =>
  closeGestureRows(section, ops).reduce((next, op) => applyOp(next, op).section, section);

/** Whether `ops` would lay one of `ids` over a block it doesn't lie over now. During a lift the rows it leaves are
 * still open. @param {Section} section @param {string} frame @param {string[]} ids @param {PlaceOp[]} ops
 * @param {boolean} [lifted] */
export function covers(section, frame, ids, ops, lifted = false) {
  if (!ops.length) return false;
  const next = lifted ? ops.reduce((open, op) => applyOp(open, op).section, section) : landed(section, ops);
  return newlyCovered(section, next, frame, ids).length > 0;
}

/** @param {Section} section @param {string} frame @param {string[]} ids @param {Key} ev
 * @param {FieldTitles} [fields] */
export function moveByKey(section, frame, ids, ev, fields) {
  const step = ev.shiftKey ? 0 : ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
  // A host that takes no new order still moves past a whole row, on the grid alone.
  const past = step && /** @type {{ ops: PlaceOp[] } | null} */ (stepRows(section, ids, step, frame, false));
  if (past) return { ops: past.ops, label: `Moved ${partName(section, ids, fields)}` };
  if (ids.length > 1) return { ops: groupPlaceOps(section, { frame, ids }, ev, resolvePlaces), label: GROUP_LABEL };
  const id = ids[0];
  const op = /** @type {PlaceOp | null} */ (placeOpFor(section, { frame, id }, ev, resolvePlaces));
  const name = stepName(section.blocks.find((block) => block.id === id), undefined, fields);
  return { ops: op ? [op] : [], label: `${ev.shiftKey ? 'Resized' : 'Moved'} ${name}` };
}

/** The keyboard lift for one editor. `onSay` hears what each lift, move, drop and put-back did, in words.
 * @param {{ getFields?: () => FieldTitles, onSay?: (text: string) => void }} [host] */
export function createKeyboardLift({ getFields, onSay } = {}) {
  // The key models plan the move here. The editor records its own undo step after acceptance.
  const history = createStack({ limit: 1 });
  let landing = '', kept = false;
  // A drop says where the block lands too, once the rows it left close under it, and what it now overlaps.
  const say = (/** @type {string} */ text, more = landing) => { if (text) onSay?.(more ? `${text}. ${more}` : text); };
  /** Why a drop is not made, or ''.
   * @param {Section} base @param {PlaceOp[]} ops @param {string} frame @param {string[]} ids */
  const stays = (base, ops, frame, ids) =>
    kept && ops.length && !resized(base, frame, ops) ? refusal(base, landed(base, ops), frame, ids, getFields?.()) : '';
  const single = createKeyLift({ history, boxes: resolvePlaces, getFields, say });
  const group = createGroupKeyLift({ history, boxes: resolvePlaces });
  /** @type {Section | null} */ let before = null;
  /** @type {PlaceOp[]} */ let singleOps = [];

  /** Says where a key left `ids` once `ops` apply to `section` and the rows they leave close (`lifted`: a lift's
   * run, still open), what they now overlap, or why the key did nothing.
   * @param {Section} section @param {string} frame @param {string[]} ids @param {Key} ev @param {PlaceOp[]} ops
   * @param {boolean} [lifted] */
  function tell(section, frame, ids, ev, ops, lifted = false) {
    if (!ops.length) { say(stuckSaid(section, ids, ev, getFields?.())); return; }
    let open = section, next;
    try {
      for (const op of ops) open = applyOp(open, op).section;
      next = lifted ? open : landed(section, ops);
    } catch { return; }
    // Alt+Down on the bottom block: its row closes back under it, so it has not moved.
    if (!lifted && unmoved(section, next, frame)) { say(stuckSaid(section, ids, ev, getFields?.())); return; }
    say(moveSaid(next, frame, ids, !!ev.shiftKey, getFields?.(), section, open, lifted));
  }

  return {
    lifted: () => group.lifted() ?? single.lifted(),
    say,
    tell,
    /** @param {Section} section @param {string} frame @param {string[]} ids @param {Key} ev
     * @param {boolean} apart whether an article's blocks are kept off each other */
    begin(section, frame, ids, ev, apart) {
      kept = apart;
      const result = ids.length > 1 ? group.press(section, { frame, ids }, ev)
        : single.press(section, { frame, id: ids[0] }, ev);
      if (result.handled) before = section;
      if (result.handled && ids.length > 1) say(`Lifted ${ids.length} blocks. ${LIFT_KEYS}`);
      return result.handled;
    },
    /** @param {Section} section @param {Key} ev @returns {Section} */
    nudge(section, ev) {
      const held = group.lifted();
      if (held) {
        const { section: next, ops } = group.press(section, held, ev);
        tell(section, held.frame, held.ids, ev, ops ?? [], true);
        return next;
      }
      const target = single.lifted(), result = single.press(section, target, ev);
      if (result.op) singleOps.push(result.op);
      tell(section, target.frame, [target.id], ev, result.op ? [result.op] : [], true);
      return result.section;
    },
    /** @param {Section} section @param {boolean} drop */
    finish(section, drop) {
      const base = before ?? section;
      before = null;
      const held = group.lifted();
      if (held) {
        const { ops } = group.press(section, held, { key: drop ? 'Enter' : 'Escape' });
        const n = held.ids.length, over = drop && stays(base, ops, held.frame, held.ids);
        say(drop && !over ? `Dropped ${n} blocks` : `${n} blocks put back`, over || '');
        return { base, ops: over ? [] : ops, label: GROUP_LABEL };
      }
      const target = single.lifted();
      // lift.js says the drop or the put-back; the editor then commits the run as its own step.
      let ops = drop ? collapseLiftOps(singleOps) : [];
      singleOps = [];
      const over = stays(base, ops, target.frame, [target.id]);
      // The drop says an overlap it makes too, as a key move does.
      try {
        landing = ops.length
          ? over || landingSaid(landed(base, ops), target.frame, target.id, section, base) : '';
      }
      catch { landing = ''; }
      try {
        if (over) ops = [];
        if (drop && !over) single.drop();
        else single.press(section, target, { key: 'Escape' });
      } finally { landing = ''; }
      const name = stepName(base.blocks.find((block) => block.id === target.id), undefined, getFields?.());
      return { base, ops, label: `Moved ${name} by keyboard` };
    },
  };
}

/** @param {KeyboardEvent} ev */
export function isDeleteKey(ev) {
  return (ev.key === 'Delete' || ev.key === 'Backspace') && keyFlags(ev).plain;
}

/** @param {ReturnType<typeof createKeyboardLift>} keys @param {Key} ev
 * @param {{section: Section, ids: string[], frame: () => string, fields?: () => FieldTitles,
 *   drop: () => void, cancel: () => void, nudge: (next: Section) => void,
 *   move: (ops: PlaceOp[], label: string) => void, begin: () => void, apart?: boolean }} state */
export function handleMoveKey(keys, ev, { section, ids, frame, fields, drop, cancel, nudge, move, begin,
  apart = true }) {
  const { plain, arrow, modifier } = keyFlags(ev);
  // Plain arrows move focus between blocks (the canvas takes them first). Alt+arrows move the selection one cell,
  // Shift+arrows (with or without Alt) resize it, and once Space lifts it plain arrows move it too.
  const alt = isArrow(ev.key) && ev.altKey && !ev.metaKey && !ev.ctrlKey;
  const step = alt ? { key: ev.key, shiftKey: ev.shiftKey } : ev;
  if (keys.lifted()) {
    if (ev.key === 'Tab' || modifier) return false;
    if (plain && (ev.key === ' ' || ev.key === 'Enter')) { drop(); return true; }
    if (plain && ev.key === 'Escape') { cancel(); return true; }
    if (arrow || alt) {
      const next = keys.nudge(section, step);
      if (next !== section) nudge(next);
      return true;
    }
    drop();
    return false;
  }
  if (alt || (arrow && ev.shiftKey)) {
    const { ops, label } = moveByKey(section, frame(), ids, step, fields?.());
    const upright = apart && !ev.shiftKey && ops.length && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown');
    const over = upright && refusal(section, landed(section, ops), frame(), ids, fields?.());
    if (over) { keys.say(over); return true; }
    if (alt || ops.length) move(ops, label);
    keys.tell(section, frame(), ids, step, ops);
    return true;
  }
  if (plain && ev.key === ' ' && keys.begin(section, frame(), ids, ev, apart)) { begin(); return true; }
  return false;
}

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
