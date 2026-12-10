import { resolvePlaces } from '../canvas/grid.js';
import { createGroupKeyLift, groupPlaceOps } from '../core/keys/group-lift.js';
import { createKeyLift, isArrow, placeOpFor } from '../core/keys/lift.js';
import { createStack } from '../history/stack.js';
import { blockName } from '../model/block-name.js';
import { applyOp } from '../ops/place.js';
import { collapseLiftOps } from './commit.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {Parameters<ReturnType<typeof createGroupKeyLift>['press']>[2]} Key */

const GROUP_LABEL = 'Moved selected blocks';
const MODIFIERS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/** @param {Key} ev */
export function keyFlags({ key, shiftKey, metaKey, ctrlKey, altKey }) {
  const command = metaKey || ctrlKey || altKey;
  return { plain: !shiftKey && !command, arrow: isArrow(key) && !command, modifier: MODIFIERS.has(key) };
}

/** @param {Section} section @param {string} frame @param {string[]} ids @param {Key} ev
 * @param {FieldTitles} [fields] */
export function moveByKey(section, frame, ids, ev, fields) {
  if (ids.length > 1) return { ops: groupPlaceOps(section, { frame, ids }, ev, resolvePlaces), label: GROUP_LABEL };
  const id = ids[0];
  const op = /** @type {PlaceOp | null} */ (placeOpFor(section, { frame, id }, ev, resolvePlaces));
  const name = blockName(section.blocks.find((block) => block.id === id), undefined, fields);
  return { ops: op ? [op] : [], label: `${ev.shiftKey ? 'Resized' : 'Moved'} ${name}` };
}

/** @param {() => FieldTitles} [getFields] */
export function createKeyboardLift(getFields) {
  // The key models plan the move here. The editor records its own undo step after acceptance.
  const history = createStack({ limit: 1 });
  const single = createKeyLift({ history, boxes: resolvePlaces, getFields });
  const group = createGroupKeyLift({ history, boxes: resolvePlaces });
  /** @type {Section | null} */ let before = null;
  /** @type {PlaceOp[]} */ let singleOps = [];

  return {
    lifted: () => group.lifted() ?? single.lifted(),
    /** @param {Section} section @param {string} frame @param {string[]} ids @param {Key} ev */
    begin(section, frame, ids, ev) {
      const result = ids.length > 1 ? group.press(section, { frame, ids }, ev)
        : single.press(section, { frame, id: ids[0] }, ev);
      if (result.handled) before = section;
      return result.handled;
    },
    /** @param {Section} section @param {Key} ev @returns {Section} */
    nudge(section, ev) {
      const held = group.lifted();
      if (held) return group.press(section, held, ev).section;
      const result = single.press(section, single.lifted(), ev);
      if (result.op) singleOps.push(result.op);
      return result.section;
    },
    /** @param {Section} section @param {boolean} drop */
    finish(section, drop) {
      const base = before ?? section;
      before = null;
      const held = group.lifted();
      if (held) {
        const { ops } = group.press(section, held, { key: drop ? 'Enter' : 'Escape' });
        return { base, ops, label: GROUP_LABEL };
      }
      const target = single.lifted();
      single.press(section, target, { key: 'Escape' });
      const ops = drop ? collapseLiftOps(singleOps) : [];
      singleOps = [];
      const name = blockName(base.blocks.find((block) => block.id === target.id), undefined, getFields?.());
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
 *   move: (ops: PlaceOp[], label: string) => void, begin: () => void }} state */
export function handleMoveKey(keys, ev, { section, ids, frame, fields, drop, cancel, nudge, move, begin }) {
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
    if (alt || ops.length) move(ops, label);
    return true;
  }
  if (plain && ev.key === ' ' && keys.begin(section, frame(), ids, ev)) { begin(); return true; }
  return false;
}

// A direct keyboard gesture previews the open grid, like a Space lift, until the chord ends.
const KEY_IDLE_MS = 600;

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
        preview = ops.reduce((next, op) => applyOp(next, op).section, preview ?? base);
        for (const op of ops) {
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
      return { ops, label };
    },
  };
}
