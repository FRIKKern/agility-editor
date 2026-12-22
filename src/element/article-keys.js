// One held Alt gesture can cross multiple writes. Keep directions, never precomputed positions or
// revision fences. Each key is planned against the last accepted section once its save has settled.
import { articleFlow, stepArticle } from '../canvas/article-flow.js';
import { outOfRow, pageFollows, partName, partPlace, partStuck } from '../canvas/article-said.js';
import { overlapSaid } from '../canvas/landed-said.js';
import { stepRows } from '../canvas/row-flow.js';
import { rowFlow } from '../canvas/row-groups.js';
import { blockChooser } from './choose-blocks.js';
import { isArrow } from '../core/keys/lift.js';
import { covers, handleMoveKey, keyChord, moveByKey } from './keyboard.js';
import { moveWrites } from './move-writes.js';
import { moveGesture } from './move-gesture.js';
import { moveSaid, stuckSaid } from './move-said.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */
// A waiting move names every block it was typed for, so a changed selection cancels it.
const JOIN = '\0';
const FIXED = "The selected blocks can't be moved up or down together here.";

/** @param {import('./host-local.js').ControllerHost} host
 * @param {ReturnType<typeof import('./keyboard.js').createKeyRun>} run
 * @param {(base: Section, label: string, ops: import('../canvas/article-flow.js').FlowOp[],
 *   focus: string, arrange: boolean,
 *   target?: import('./commit.js').FocusPlan, rollback?: () => void) => boolean} commit
 * @param {() => { section: Section | null, frame: string, epoch: number, gen: number, ids: string[],
 *   allowed: boolean, busy: boolean, locked: boolean,
 *   keys: ReturnType<typeof import('./keyboard.js').createKeyboardLift> }} read
 * @param {{ drop: () => void, cancel: () => void, nudge: (next: Section) => void, begin: () => void,
 *   finishKeyRun: () => void, takeHistory: (side: 'undo' | 'redo', queued?: boolean) => boolean,
 *   error: (err: unknown, code: string) => object }} callbacks */
export function editorKeys(host, run, commit, read, callbacks) {
  const gesture = moveGesture(() => host.getDocument?.(), callbacks.finishKeyRun);
  const writes = moveWrites(host, () => read().locked, callbacks.takeHistory, move, gesture.end);
  /** @type {import('./host-local.js').SayNote} */ const say = (text, section) => host.onSay?.(text, section);
  const chooser = blockChooser(say);
  // The blocks last moved. While a write runs, several blocks go on only if they are the ones already moving.
  let part = '';

  // Once its last write has landed the part rests, and a later save holds it back like any other.
  function rested() { if (!writes.saving && !writes.waiting) part = ''; }

  // Several blocks lifted in an article: whether Alt can move them instead, and whether they have left their rows.
  /** @type {{ allowed: boolean, left: boolean } | null} */ let lift = null;

  /** An arrow that would lay several lifted article blocks over other words is not taken. Sideways they stay in
   * their own rows, so that is free until they have gone up or down.
   * @param {Key} ev @param {Section} page @param {string} frame @param {string[]} ids */
  function held(ev, page, frame, ids) {
    if (!lift || !isArrow(ev.key) || ev.metaKey || ev.ctrlKey) return false;
    const vertical = ev.key === 'ArrowUp' || ev.key === 'ArrowDown';
    if (!vertical && !lift.left) return false;
    const { ops } = moveByKey(page, frame, ids, { key: ev.key }, host.getFields?.());
    if (!covers(page, frame, ids, ops, true)) { lift.left ||= ops.length > 0; return false; }
    // Out of the text column, Alt goes one row at a time and would cover them too.
    const stop = 'The selected blocks would cover other words there.';
    if (!lift.allowed || !articleFlow(page, frame, ids)) say(stop);
    else say(stop + ' Drop them with Space. Then Alt+Up or Alt+Down moves them past a block.', page);
    return true;
  }

  /** Alt+Shift+Up or Alt+Shift+Down that would lay article blocks over other words: say what to do instead.
   * @param {Key} ev @param {Section} page @param {string} frame @param {string[]} ids */
  function refused(ev, page, frame, ids) {
    const many = ids.length > 1;
    const resize = keyChord(ev) === 'resize' && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown');
    if (!resize || !articleFlow(page, frame, ids)) return false;
    const fields = host.getFields?.();
    if (!covers(page, frame, ids, moveByKey(page, frame, ids, ev, fields).ops)) return false;
    if (!many) say(`${partName(page, ids, fields)} can't grow here. It would cover another block.`);
    else if (read().allowed) say('Alt+Up or Alt+Down moves the selected blocks together.', page);
    else say(FIXED);
    return true;
  }

  /** @param {Section} page @param {string} label @param {Parameters<typeof commit>[2]} ops
   * @param {symbol} group @param {(accepted: Section) => string} [message] */
  function send(page, label, ops, group, message) {
    writes.begin('move');
    commit(page, label, ops, 'key', true, {
      group,
      report(error) {
        if (error) { writes.reject(error.message); return; }
        if (message) say(message(/** @type {Section} */ (read().section)));
      },
    }, () => { writes.clear(); host.onRender(); });
  }

  /** @param {import('./move-writes.js').Direction} next */
  function move({ key, group, id, frame }) {
    const { section: page, ids, allowed, frame: active } = read();
    const drawn = run.preview ?? page;
    if (!page || !drawn || !ids.length || !allowed || frame !== active || ids.join(JOIN) !== id ||
      !(articleFlow(drawn, frame, ids) || rowFlow(drawn, frame, ids))) {
      writes.cancelWaiting();
      say('The selection or layout changed. Cancelled the waiting move.');
      return;
    }
    const fields = host.getFields?.();
    const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    const row = step ? stepRows(drawn, ids, step, frame) : null;
    const ops = row?.ops ?? (step ? stepArticle(drawn, ids, step, frame)
      : moveByKey(drawn, frame, ids, { key }, fields).ops);
    if (!ops.length) {
      say(step ? partStuck(drawn, ids, step, fields) : stuckSaid(drawn, ids, { key }, fields));
      if (writes.waiting) queueMicrotask(writes.drain);
      return;
    }
    const label = `Moved ${partName(drawn, ids, fields)}`;
    const batch = run.take(page);
    send(page, label, [...(batch?.ops ?? []), ...ops], group, accepted =>
      step ? `${label}${row?.left ? outOfRow(step) : `. ${partPlace(accepted, ids, row ? frame : '')}`}${
        pageFollows(page, accepted, frame)}`
        : moveSaid(accepted, frame, ids, false, fields, page, accepted));
  }

  const input = {
    end: gesture.end, cancelWaiting: writes.cancel,
    /** The pointer's step. It shows where the blocks went, but not that the other page changed too, or that
     * they cover others.
     * @param {any} ops one, or a list @param {string} label */
    drag(ops, label) {
      const { section, ids, frame, locked } = read(), list = [ops].flat();
      if (!section || locked) return;
      commit(section, label, list, '', true, { report(error) {
        const now = read().section, moved = !error && list.some(({ op }) => op === 'move-block');
        const follows = moved && pageFollows(section, now, frame);
        if (follows) say(`${label}. ${partPlace(now, ids)}${follows}`);
        else if (!error) {
          // A free drop can land on words it didn't cover before, or leave them clear: said as a key says it, once.
          const at = list.filter(({ op }) => op === 'place').map(({ id }) => id);
          const over = overlapSaid(now, frame, at, section, host.getFields?.(), false, true);
          if (over) say(`${label}. ${over}`);
        }
      } });
    },
    clear() { writes.clear(); chooser.reset(); },
    settled(/** @type {boolean} */ failed) { writes.settled(failed); rested(); },
    resume(/** @type {boolean} */ failed) { writes.resume(failed); rested(); },
    deselect() { gesture.end(); writes.cancelWaiting(); chooser.reset(); },
    finish() {
      const { section } = read();
      const batch = run.take(section);
      if (!batch || !section) return;
      if (!batch.ops.length) { host.onSyncChrome(); return; }
      if (host.isReadOnly()) { host.onRender(); return; }
      if (batch.chord === 'move' && gesture.group) send(section, batch.label, batch.ops, gesture.group);
      else commit(section, batch.label, batch.ops, 'key', true, undefined, () => host.onRender());
    },
    undoTitle: writes.undoTitle, redoTitle: writes.redoTitle, reject: writes.reject,
    beginHistory(/** @type {'undo' | 'redo'} */ side) { chooser.reset(); writes.begin(side); },
    history(/** @type {'undo' | 'redo'} */ side) {
      if (run.preview && gesture.group) input.finish();
      gesture.end();
      return writes.request(side);
    },
    release(/** @type {Key} */ ev) {
      run.release(ev);
      if (ev.key === 'Alt' && !ev.altKey) gesture.end();
    },
    handleKey(/** @type {Key} */ ev) {
      if (ev.key === 'Escape' && writes.cancel()) return true;
      const before = read();
      if (!before.section || !before.ids.length) return false;
      const running = !!run.preview;
      if (!before.locked && run.interrupts(ev)) callbacks.finishKeyRun();
      const { section, ids, frame, keys, gen, epoch, locked } = read();
      if (!section || gen !== before.gen || epoch !== before.epoch) return false;
      if (!keys.lifted()) {
        if (chooser.step(ev, { section, frame, ids, movable: read().allowed && !host.isReadOnly() })) return true;
        // Escape first ends what is under way: a drag, a waiting move, a lift, or a gesture still held.
        if (!running && chooser.one(ev, { section, ids, fields: host.getFields?.() })) return true;
      }
      if (input.reorder(ev)) return true;
      if (locked) return false;
      const page = run.preview ?? section;
      if (keys.lifted()) { if (held(ev, page, frame, ids)) return true; }
      else if (refused(ev, page, frame, ids)) return true;
      else lift = ids.length > 1 && articleFlow(page, frame, ids) ? { allowed: read().allowed, left: false } : null;
      return handleMoveKey(keys, ev, {
        ...callbacks, section: page, ids, frame: () => frame, fields: host.getFields,
        move(ops, label) {
          const chord = keyChord(ev);
          if (!chord) { commit(section, label, ops, 'key', true); return; }
          try { run.push(section, ops, label, chord); }
          catch (err) { host.onEmit('error', callbacks.error(err, 'apply-failed')); return; }
          if (ops.length) host.onPreview?.(run.preview, frame, ids);
        },
      });
    },
    reorder(/** @type {Key} */ ev) {
      if (keyChord(ev) !== 'move') {
        if (!['Shift', 'Alt', 'Control', 'Meta'].includes(ev.key)) gesture.end();
        return false;
      }
      const { section, ids, frame, allowed, locked, busy, keys } = read();
      if (!section || (locked && !busy && !writes.saving)) return false;
      if (writes.historyPending) { say('Wait for Undo or Redo to finish.'); return true; }
      const horizontal = ev.key === 'ArrowLeft' || ev.key === 'ArrowRight';
      const page = run.preview ?? section, article = articleFlow(page, frame, ids);
      const flow = article || (!horizontal && Boolean(rowFlow(page, frame, ids)));
      const id = ids.join(JOIN);
      if (!allowed || !ids.length || !flow || (locked && ids.length > 1 && id !== part)) {
        if (locked) say(`Wait for saving to finish before moving ${ids.length > 1 ? 'these blocks' : 'this block'}.`);
        // This host can't take a new order. Going one grid row at a time would cover other words, so stay.
        else if (article && ids.length > 1 && !horizontal && !keys.lifted()) {
          say(FIXED);
          return true;
        }
        return locked;
      }
      const preview = horizontal && (!gesture.group || run.preview) && !locked && !writes.waiting;
      const group = gesture.touch();
      part = id;
      if (preview) return false;
      writes.enqueue({ key: ev.key, group, id, frame });
      return true;
    },
  };
  return input;
}
