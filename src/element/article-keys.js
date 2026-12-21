// One held Alt gesture can cross multiple writes. Keep directions, never precomputed positions or
// revision fences. Each key is planned against the last accepted section once its save has settled.
import { articleFlow, reorderArticle } from '../canvas/article-flow.js';
import { stepName } from '../model/block-said.js';
import { handleMoveKey, keyChord, moveByKey } from './keyboard.js';
import { moveWrites } from './move-writes.js';
import { moveGesture } from './move-gesture.js';
import { moveSaid, stuckSaid } from './move-said.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */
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
  const say = text => host.onSay?.(text);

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
    const from = drawn?.blocks.findIndex(block => block.id === id) ?? -1;
    if (!page || !drawn || from < 0 || !allowed || frame !== active || ids.length !== 1 || ids[0] !== id ||
      !articleFlow(drawn, frame, id)) {
      writes.cancelWaiting();
      say('The selection or layout changed. Cancelled the waiting move.');
      return;
    }
    const fields = host.getFields?.();
    const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    const to = from + step;
    const name = stepName(drawn.blocks[from], undefined, fields);
    const ops = step ? reorderArticle(drawn, id, to, frame) : moveByKey(drawn, frame, [id], { key }, fields).ops;
    if (!ops.length) {
      say(step ? `${name} is already the ${step < 0 ? 'first' : 'last'} block.`
        : stuckSaid(drawn, [id], { key }, fields));
      if (writes.waiting) queueMicrotask(writes.drain);
      return;
    }
    const label = `Moved ${name}`;
    const batch = run.take(page);
    send(page, label, [...(batch?.ops ?? []), ...ops], group, accepted =>
      step ? `${label}. Block ${to + 1} of ${page.blocks.length}.`
        : moveSaid(accepted, frame, [id], false, fields, page, accepted));
  }

  const input = {
    clear: writes.clear, end: gesture.end, settled: writes.settled, resume: writes.resume, cancelWaiting: writes.cancel,
    deselect() { gesture.end(); writes.cancelWaiting(); },
    finish() {
      const { section } = read();
      const batch = run.take(section);
      if (!batch || !section) return;
      if (!batch.ops.length) { host.onSyncChrome(); return; }
      if (host.isReadOnly()) { host.onRender(); return; }
      if (batch.chord === 'move' && gesture.group) send(section, batch.label, batch.ops, gesture.group);
      else commit(section, batch.label, batch.ops, 'key', true, undefined, () => host.onRender());
    },
    undoTitle: writes.undoTitle, redoTitle: writes.redoTitle, beginHistory: writes.begin, reject: writes.reject,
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
      if (!before.locked && run.interrupts(ev)) callbacks.finishKeyRun();
      const { section, ids, frame, keys, gen, epoch, locked } = read();
      if (!section || gen !== before.gen || epoch !== before.epoch) return false;
      if (input.reorder(ev)) return true;
      if (locked) return false;
      return handleMoveKey(keys, ev, {
        ...callbacks, section: run.preview ?? section, ids, frame: () => frame, fields: host.getFields,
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
      const { section, ids, frame, allowed, locked, busy } = read();
      if (!section || (locked && !busy && !writes.saving)) return false;
      if (writes.historyPending) { say('Wait for Undo or Redo to finish.'); return true; }
      if (!allowed || ids.length !== 1 || !articleFlow(run.preview ?? section, frame, ids[0])) {
        if (locked) say('Wait for saving to finish before moving this block.');
        return locked;
      }
      const horizontal = ev.key === 'ArrowLeft' || ev.key === 'ArrowRight';
      const preview = horizontal && (!gesture.group || run.preview) && !locked && !writes.waiting;
      const group = gesture.touch();
      if (preview) return false;
      writes.enqueue({ key: ev.key, group, id: ids[0], frame });
      return true;
    },
  };
  return input;
}
