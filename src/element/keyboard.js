import { partName } from '../canvas/article-said.js';
import { newlyCovered, wouldCover } from '../canvas/covered.js';
import { resolvePlaces } from '../canvas/grid.js';
import { stepRows } from '../canvas/row-flow.js';
import { createGroupKeyLift, groupPlaceOps } from '../core/keys/group-lift.js';
import { createKeyLift, isArrow, placeOpFor } from '../core/keys/lift.js';
import { createStack } from '../history/stack.js';
import { stepName } from '../model/block-said.js';
import { applyOp } from '../ops/place.js';
import { closeGestureRows, collapseLiftOps } from './commit.js';
import { MODIFIERS } from './key-run.js';
import { landingSaid, moveSaid, moveShort, stuckSaid, stuckShort, unmoved } from './move-said.js';

export { createKeyRun } from './key-run.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {Parameters<ReturnType<typeof createGroupKeyLift>['press']>[2]} Key */

const GROUP_LABEL = 'Moved selected blocks';
const LIFT_KEYS = 'Arrows move, Space drops, Escape puts back';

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
 * @param {{ getFields?: () => FieldTitles, onSay?: import('./host-local.js').SayNote }} [host] */
export function createKeyboardLift({ getFields, onSay } = {}) {
  // The key models plan the move here. The editor records its own undo step after acceptance.
  const history = createStack({ limit: 1 });
  let landing = '', kept = false;
  /** @type {{ short: string } | undefined} */ let landingHow;
  let waits = false; // what a drop says waits for its answer (`dropped`)
  /** @type {ReturnType<typeof dropSaid> | null} */ let drops = null;
  /** @param {string} text @param {string} more where it lands @param {typeof landingHow} how */
  function dropSaid(text, more, how) {
    const short = `${text.replace('Dropped', 'Dropping')}.`, asks = `${short} The page waits for an answer.`;
    let late = false, done = false;
    /** @type {ReturnType<typeof setTimeout>} */ let timer;
    return {
      /** An app has yet to answer. That is seen at once, and read out only if the answer isn't there very soon. */
      asked() {
        if (done) return;
        late = true;
        onSay?.(asks, { short, quiet: true });
        timer = setTimeout(() => onSay?.(asks, { short, over: asks }), 100);
      },
      stop() { clearTimeout(timer); },
      /** @param {boolean} taken @param {boolean} [here] whether the layout it was dropped in is still shown */
      ended(taken, here) {
        done = true;
        clearTimeout(timer);
        if (taken || late) onSay?.(!taken ? '' : more && here ? `${text}. ${more}` : text,
          late ? { ...(here && how), over: asks } : how);
      },
    };
  }
  // A drop says where the block lands too, once the rows it left close under it, and what it now overlaps.
  const say = (/** @type {string} */ text, more = landing, how = landingHow) => {
    // How to go on after a lift is about keys. What was lifted comes first.
    const lifted = text.endsWith(LIFT_KEYS) && { short: text.slice(0, -LIFT_KEYS.length - 1), keys: true };
    const speak = () => onSay?.(more ? `${text}. ${more}` : text, lifted || how);
    if (waits) drops = dropSaid(text, more, how); else if (text) speak();
    waits = false;
  };
  /** Why a drop is not made, or null.
   * @param {Section} base @param {PlaceOp[]} ops @param {string} frame @param {string[]} ids */
  const stays = (base, ops, frame, ids) =>
    kept ? wouldCover(base, ops, frame, ids, getFields?.()) : null;
  const single = createKeyLift({ history, boxes: resolvePlaces, getFields, say });
  const group = createGroupKeyLift({ history, boxes: resolvePlaces });
  /** @type {Section | null} */ let before = null;
  /** @type {PlaceOp[]} */ let singleOps = [];

  /** Says where a key left `ids` once `ops` apply to `section` and the rows they leave close (`lifted`: a lift's
   * run, still open), what they now overlap, or why the key did nothing.
   * @param {Section} section @param {string} frame @param {string[]} ids @param {Key} ev @param {PlaceOp[]} ops
   * @param {boolean} [lifted] */
  function tell(section, frame, ids, ev, ops, lifted = false) {
    const stuck = () => say(stuckSaid(section, ids, ev, getFields?.()), '', stuckShort(ids, ev));
    if (!ops.length) { stuck(); return; }
    let open = section, next;
    try {
      for (const op of ops) open = applyOp(open, op).section;
      next = lifted ? open : landed(section, ops);
    } catch { return; }
    // Alt+Down on the bottom block: its row closes back under it, so it has not moved.
    if (!lifted && unmoved(section, next, frame)) { stuck(); return; }
    say(moveSaid(next, frame, ids, !!ev.shiftKey, getFields?.(), section, open, lifted), '',
      moveShort(next, frame, ids, getFields?.(), section, lifted, ev.shiftKey ? undefined : open));
  }

  return {
    lifted: () => group.lifted() ?? single.lifted(),
    say,
    tell,
    /** What there is to say of a drop that is about to be sent. It goes with that step, and never with the next. */
    dropped() {
      const said = drops;
      drops = null;
      return said;
    },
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
        const n = held.ids.length, over = !drop ? null : stays(base, ops, held.frame, held.ids);
        waits = drop && !over && ops.length > 0;
        say(drop && !over ? `Dropped ${n} blocks` : `${n} blocks put back`, over?.text ?? '', over?.how);
        return { base, ops: over ? [] : ops, label: GROUP_LABEL };
      }
      const target = single.lifted();
      // lift.js says the drop or the put-back; the editor then commits the run as its own step.
      let ops = drop ? collapseLiftOps(singleOps) : [];
      singleOps = [];
      const over = stays(base, ops, target.frame, [target.id]);
      // The drop says an overlap it makes too, as a key move does.
      try {
        const after = ops.length && !over ? landed(base, ops) : null;
        landing = over?.text ?? (after ? landingSaid(after, target.frame, target.id, section, base) : '');
        landingHow = over?.how
          ?? (after ? moveShort(after, target.frame, [target.id], getFields?.(), base, false, section) : undefined);
      }
      catch { landing = ''; landingHow = undefined; }
      try {
        if (over) ops = [];
        waits = ops.length > 0;
        if (drop && !over) single.drop();
        else single.press(section, target, { key: 'Escape' });
      } finally { landing = ''; landingHow = undefined; }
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
 *   move: (ops: PlaceOp[], label: string) => unknown, begin: () => void, apart?: boolean }} state */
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
    const over = apart && wouldCover(section, ops, frame(), ids, fields?.());
    if (over) { keys.say(over.text, '', over.how); return true; }
    // `false`: refused at once, and what was said of that stands.
    if ((alt || ops.length) && move(ops, label) === false) return true;
    keys.tell(section, frame(), ids, step, ops);
    return true;
  }
  if (plain && ev.key === ' ' && keys.begin(section, frame(), ids, ev, apart)) { begin(); return true; }
  return false;
}
