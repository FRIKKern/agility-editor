// One held Alt gesture can cross multiple writes. Keep directions, never precomputed positions or
// revision fences. Each key is planned against the last accepted section once its save has settled.
import { articleFlow, placedAsDrawn, withDrawnPlaces } from '../canvas/article-flow.js';
import { movedSaid, partName } from '../canvas/article-said.js';
import { rowFlow } from '../canvas/row-groups.js';
import { altMove } from './alt-move.js';
import { blockChooser } from './choose-blocks.js';
import { dropWords, orderSaid } from './drop-words.js';
import { keyChord } from './key-run.js';
import { handleMoveKey } from './keyboard.js';
import { liftRules } from './lift-rules.js';
import { moveWrites, WAIT } from './move-writes.js';
import { moveGesture } from './move-gesture.js';
import { moveSaid, moveShort } from './move-said.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */
// A waiting move names every block it was typed for, so a changed selection cancels it.
const JOIN = '\0';

/** @param {import('./host-local.js').ControllerHost} host
 * @param {ReturnType<typeof import('./key-run.js').createKeyRun>} run
 * @param {(base: Section, label: string, ops: import('../canvas/article-flow.js').FlowOp[],
 *   focus: string, arrange: import('./commit.js').Arrange,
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
  /** @type {import('./host-local.js').SayNote} */ const say = (text, how) => host.onSay?.(text, how);
  const chooser = blockChooser(say), rules = liftRules(host, () => read().allowed, say);
  // The blocks last moved. While a write runs, several blocks go on only if they are the ones already moving.
  let part = '';

  // Once its last write has landed the part rests, and a later save holds it back like any other.
  function rested() { if (!writes.saving && !writes.waiting) part = ''; }

  /** @param {Section} page @param {string} label @param {Parameters<typeof commit>[2]} ops
   * @param {symbol} group @param {(accepted: Section) => void} [message] */
  function send(page, label, ops, group, message) {
    writes.begin('move');
    commit(page, label, ops, 'key', true, {
      group,
      report(error) {
        if (error) { writes.reject(error.message); return; }
        message?.(/** @type {Section} */ (read().section));
      },
    }, () => { writes.clear(); host.onRender(); });
  }

  /** @param {import('./move-writes.js').Direction} next */
  function move({ key, group, id, frame }) {
    const { section: page, ids, allowed, frame: active } = read();
    const now = run.preview ?? page, drawn = now && placedAsDrawn(now, frame, ids);
    if (!page || !drawn || !ids.length || !allowed || frame !== active || ids.join(JOIN) !== id ||
      !(articleFlow(drawn, frame, ids) || rowFlow(drawn, frame, ids))) {
      writes.cancelWaiting();
      say('The selection or layout changed. Cancelled the waiting move.', { short: 'Cancelled the waiting move.' });
      return;
    }
    const fields = host.getFields?.();
    const { ops: moves, step, grid, left, why, how } = altMove(drawn, frame, ids, key, fields);
    const ops = withDrawnPlaces(now, frame, ids, moves);
    if (why) {
      say(why, how);
      if (writes.waiting) queueMicrotask(writes.drain);
      return;
    }
    const label = `Moved ${partName(drawn, ids, fields)}`;
    const batch = run.take(page);
    send(page, label, [...(batch?.ops ?? []), ...ops], group, (accepted) => {
      if (!step) {
        say(moveSaid(accepted, frame, ids, false, fields, page, accepted),
          moveShort(accepted, frame, ids, fields, page));
        return;
      }
      const said = movedSaid(page, accepted, frame, ids, label, { grid, left, fields });
      say(said.text, said.how);
    });
  }

  const input = {
    end: gesture.end, cancelWaiting: writes.cancel,
    /** The pointer's step. No steps: `label` is why it was not made.
     * @param {any} ops one, or a list @param {string} label
     * @param {import('../canvas/pointer.js').Planned} [planned] they are the very steps the dashed box was drawn
     * from */
    drag(ops, label, planned) {
      const { section, ids, frame, locked, busy } = read(), list = [ops].flat();
      if (!section) return;
      // The save's answer changes the page that a drag starts from.
      if (busy) { say(WAIT); return; }
      if (locked) return;
      if (!list.length) { if (label) say(label, planned?.how); return; }
      commit(section, label, list, '', planned ? 'planned' : true, { report(error) {
        const said = error ? null
          : dropWords(section, read().section, frame, ids, list, label, planned, host.getFields?.());
        if (said) say(said.text, said.how);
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
      else {
        const { ids, frame } = read(), move = batch.chord === 'move';
        commit(section, batch.label, batch.ops, 'key', true, move ? { report(error) {
          const said = error ? null
            : orderSaid(section, read().section, frame, ids, batch.label, host.getFields?.());
          if (said) say(said.text, said.how);
        } } : undefined, () => host.onRender());
      }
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
      const now = run.preview ?? section, lifts = keys.lifted() || ev.key === ' ';
      const page = lifts ? now : placedAsDrawn(now, frame, ids);
      if ((keys.lifted() ? rules.held : rules.grows)(ev, page, frame, ids)) return true;
      return handleMoveKey(keys, ev, {
        ...callbacks, section: page, ids, frame: () => frame, fields: host.getFields,
        // In one column a host that takes no new order can only go over the others, a row at a time.
        apart: read().allowed || !articleFlow(page, frame, ids),
        move(ops, label) {
          const chord = keyChord(ev);
          if (!chord) { commit(section, label, withDrawnPlaces(now, frame, ids, ops), 'key', true); return; }
          try { run.push(section, withDrawnPlaces(now, frame, ids, ops), label, chord); }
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
      const page = placedAsDrawn(run.preview ?? section, frame, ids), article = articleFlow(page, frame, ids);
      const flow = article || (!horizontal && Boolean(rowFlow(page, frame, ids)));
      const id = ids.join(JOIN);
      if (!allowed || !ids.length || !flow || (locked && ids.length > 1 && id !== part)) {
        if (locked) say(`Wait for saving to finish before moving ${ids.length > 1 ? 'these blocks' : 'this block'}.`,
          { short: 'Wait for saving to finish.' });
        // This host can't take a new order. Going one grid row at a time would cover other words, so stay.
        else if (article && ids.length > 1 && !horizontal && !keys.lifted()) {
          rules.fixed();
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
