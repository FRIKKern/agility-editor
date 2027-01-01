// One held Alt gesture can cross multiple writes. Keep directions, never precomputed positions or
// revision fences. Each key is planned against the last accepted section once its save has settled.
import { articleFlow } from '../canvas/article-flow.js';
import { movedSaid, partName } from '../canvas/article-said.js';
import { rowFlow } from '../canvas/row-groups.js';
import { altMove } from './alt-move.js';
import { blockChooser } from './choose-blocks.js';
import { dropWords } from './drop-words.js';
import { keyChord } from './key-run.js';
import { handleMoveKey } from './keyboard.js';
import { liftRules } from './lift-rules.js';
import { moveWrites } from './move-writes.js';
import { moveGesture } from './move-gesture.js';
import { dropSaid, moveSaid, moveShort, refusedSaid } from './move-said.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */
// A waiting move names every block it was typed for, so a changed selection cancels it.
const JOIN = '\0';

/** @param {import('./host-local.js').ControllerHost} host
 * @param {ReturnType<typeof import('./key-run.js').createKeyRun>} run
 * @param {(base: Section, label: string, ops: import('../canvas/article-flow.js').FlowOp[],
 *   focus: string, arrange: import('./commit.js').Arrange,
 *   target?: import('./commit.js').FocusPlan, rollback?: () => string) => boolean} commit
 * @param {() => { section: Section | null, frame: string, epoch: number, gen: number, ids: string[],
 *   allowed: boolean, busy: boolean, locked: boolean,
 *   keys: ReturnType<typeof import('./keyboard.js').createKeyboardLift> }} read
 * @param {{ drop: () => void, cancel: () => void, nudge: (next: Section) => void, begin: () => void,
 *   finishKeyRun: () => void, takeHistory: (side: 'undo' | 'redo', queued?: boolean) => boolean,
 *   request: ReturnType<typeof import('./host-local.js').createSubmission> }} callbacks */
export function editorKeys(host, run, commit, read, callbacks) {
  const gesture = moveGesture(() => host.editor?.ownerDocument, callbacks.finishKeyRun);
  const writes = moveWrites(host, () => read().locked, callbacks.takeHistory, move, gesture.end);
  /** @type {import('./host-local.js').SayNote} */ const say = (text, how) => host.onSay?.(text, how);
  const chooser = blockChooser(say), rules = liftRules(host, () => read().allowed, say);
  // The blocks last moved. While a write runs, several blocks go on only if they are the ones already moving.
  let part = '';
  /** @type {(() => void) | undefined} */ let stopDrop;

  // Once its last write has landed the part rests, and a later save holds it back like any other.
  function rested() { if (!writes.saving && !writes.waiting) part = ''; }

  /** Says that the app said no to a step. Agility's own page says itself what goes wrong (standalone-shell.js).
   * @param {string} label @param {{ message: string }} error */
  function refused(label, { message }) {
    if (!callbacks.request.local()) writes.refuse(...refusedSaid(label), message);
  }

  /** A step was dropped: the blocks it was for are shown where they are, in the view that is open by now.
   * @param {Section} page @param {string[]} ids */
  const putBack = (page, ids) => host.onPreview?.(page, read().frame, ids);

  /** @param {Section} page @param {string} label @param {Parameters<typeof commit>[2]} ops
   * @param {symbol} group @param {(accepted: Section) => void} [message] */
  function send(page, label, ops, group, message) {
    const { ids } = read();
    writes.begin('move');
    commit(page, label, ops, 'key', true, {
      group,
      report(error) {
        if (error) { writes.reject(error.message); return; }
        message?.(/** @type {Section} */ (read().section));
      },
    }, () => { putBack(page, ids); return writes.drop(); });
  }

  /** @param {import('./move-writes.js').Direction} next */
  function move({ key, group, id, frame }) {
    const { section: page, ids, allowed, frame: active } = read();
    const drawn = run.preview ?? page;
    if (!page || !drawn || !ids.length || !allowed || frame !== active || ids.join(JOIN) !== id ||
      !(articleFlow(drawn, frame, ids) || rowFlow(drawn, frame, ids))) {
      writes.cancelWaiting();
      say('The selection or layout changed. Cancelled the waiting move.', { short: 'Cancelled the waiting move.' });
      return;
    }
    const fields = host.getFields?.();
    const { ops, step, grid, left, why, how } = altMove(drawn, frame, ids, key, fields);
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
      const said = movedSaid(page, accepted, frame, ids, label, { grid, left });
      say(said.text, said.how);
    });
  }

  const history = (/** @type {'undo' | 'redo'} */ side) => {
    if (run.preview && gesture.group) input.finish();
    gesture.end();
    return writes.request(side);
  };
  const input = {
    end: gesture.end, cancelWaiting: writes.cancel,
    /** The pointer's step. No steps: `label` is why it was not made.
     * @param {any} ops one, or a list @param {string} label
     * @param {import('../canvas/pointer.js').Planned} [planned] they are the very steps the dashed box was drawn
     * from
     * @param {boolean} [hand] a pointer release (width keys also use this path) */
    drag(ops, label, planned, hand) {
      const { section, ids, frame, locked } = read(), list = [ops].flat();
      if (!section || locked) return;
      if (!list.length) { say(label, planned?.how); return; }
      const name = () => ids.length > 1 ? `${ids.length} blocks` : partName(section, ids, host.getFields?.());
      const drop = hand && !callbacks.request.local()
        ? dropSaid(say, `Dropped ${name()}`, '', undefined, host.editor) : null;
      // The pointer has its own answer below, even when the page says it all.
      const stop = () => {
        if (stopDrop === stop) stopDrop = undefined;
        drop?.ended(false);
        return '';
      };
      if (drop) stopDrop = stop;
      const taken = commit(section, label, list, '', planned ? 'planned' : true, { report(error) {
        stop();
        if (error) { refused(label, error); return; }
        const said = dropWords(section, read().section, frame, ids, list, label, planned, host.getFields?.());
        if (said) say(said.text, said.how);
      } }, stop);
      if (drop && taken && read().busy) drop.asked(true);
    },
    /** A step by key, and a lift's drop. @param {Section} base @param {string} label
     * @param {Parameters<typeof commit>[2]} ops @param {any} refocus */
    put(base, label, ops, refocus) {
      const { keys, frame, ids } = read(), drop = keys.dropped(), taken = commit(base, label, ops, refocus, true, {
        report(error) {
          const now = read(), others = ids.length > 1 && now.ids.join(JOIN) !== ids.join(JOIN);
          drop?.ended(!error, now.frame === frame);
          // “Selected blocks” are others by now.
          if (error) refused(others ? `Moved ${ids.length} blocks` : label, error);
        },
      }, () => { drop?.ended(false); putBack(base, ids); return writes.drop(); });
      if (taken && read().busy) drop?.asked();
      if (drop) stopDrop = drop.stop;
      return taken;
    },
    // Of a page that is gone, nothing waits.
    clear() { stopDrop?.(); writes.clear(); chooser.reset(); },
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
      else input.put(section, batch.label, batch.ops, 'key');
    },
    undoTitle: writes.undoTitle, redoTitle: writes.redoTitle, reject: writes.reject,
    beginHistory(/** @type {'undo' | 'redo'} */ side) { chooser.reset(); writes.begin(side); },
    undo: () => history('undo'), redo: () => history('redo'),
    /** The step is taken, and the page is about to be drawn with it. */
    done() { host.onStep?.(true); },
    release(/** @type {Key} */ ev) {
      run.release(ev);
      if (ev.key === 'Alt' && !ev.altKey) gesture.end();
    },
    handleKey(/** @type {Key} */ ev) {
      if (ev.key === 'Escape' && writes.cancel()) return true;
      const before = read();
      // Somebody else may have deleted the chosen block: no key moves it.
      if (!before.section?.blocks.some(({ id }) => id === before.ids[0])) return false;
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
      if ((keys.lifted() ? rules.held : rules.grows)(ev, page, frame, ids)) return true;
      return handleMoveKey(keys, ev, {
        ...callbacks, section: page, ids, frame: () => frame, fields: host.getFields,
        // In one column a host that takes no new order can only go over the others, a row at a time.
        apart: read().allowed || !articleFlow(page, frame, ids),
        move(ops, label) {
          const chord = keyChord(ev);
          if (!chord) return input.put(section, label, ops, 'key');
          try { run.push(section, ops, label, chord); }
          catch (err) { host.onEmit('error', callbacks.request.error(err, 'apply-failed')); return; }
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
