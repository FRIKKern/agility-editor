// One held Alt gesture can cross multiple writes. Keep directions, never precomputed positions or
// revision fences. Each key is planned against the last accepted section once its save has settled.
import { articleFlow, reorderArticle } from '../canvas/article-flow.js';
import { stepName } from '../model/block-said.js';
import { handleMoveKey, keyChord, moveByKey } from './keyboard.js';
import { moveGesture } from './move-gesture.js';
import { moveSaid, stuckSaid } from './move-said.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */
/** @typedef {{ page: Section, origin: Section, frame: string, gen: number, epoch: number, id: string,
 *   pending: boolean, saving: boolean, undo: boolean, queue: { key: string, group: symbol }[] }} Session */
/** @param {import('./host-local.js').ControllerHost} host
 * @param {ReturnType<typeof import('./keyboard.js').createKeyRun>} run
 * @param {(base: Section, label: string, ops: import('../canvas/article-flow.js').FlowOp[],
 *   focus: string, arrange: boolean,
 *   target?: import('./commit.js').FocusPlan, rollback?: () => void) => boolean} commit
 * @param {() => { section: Section | null, frame: string, epoch: number, gen: number, ids: string[],
 *   allowed: boolean, locked: boolean, keys: ReturnType<typeof import('./keyboard.js').createKeyboardLift> }} read
 * @param {{ drop: () => void, cancel: () => void, nudge: (next: Section) => void, begin: () => void,
 *   finishKeyRun: () => void, undo: () => boolean, error: (err: unknown, code: string) => object }} callbacks */
export function editorKeys(host, run, commit, read, callbacks) {
  /** @type {Session | null} */ let session = null;
  const gesture = moveGesture(() => host.getDocument?.(), callbacks.finishKeyRun);
  const clear = () => { session = null; gesture.end(); };
  const say = text => host.onSay?.(text);

  function current() {
    if (!session) return null;
    const { section, epoch, gen, ids, frame, allowed } = read();
    if (!allowed || section !== session.page || epoch !== session.epoch || gen !== session.gen ||
      ids.length !== 1 || ids[0] !== session.id || frame !== session.frame) clear();
    return session;
  }

  // A horizontal preview can end on Alt release or timeout before a vertical key arrives. Remember
  // the checked column for this selection, independently of the history group and the save lock.
  function start() {
    const { section, frame, ids, gen, epoch, allowed, locked } = read();
    if (locked || !section || !allowed || ids.length !== 1 || !articleFlow(section, frame)) return null;
    return session = { page: section, origin: section, frame, id: ids[0], epoch, gen,
      pending: false, saving: false, undo: false, queue: [] };
  }

  /** @param {Session} task @param {string} label @param {Parameters<typeof commit>[2]} ops
   * @param {symbol} group @param {() => string} [message] */
  function send(task, label, ops, group, message) {
    task.pending = true;
    commit(task.page, label, ops, 'key', true, {
      group,
      report(error) {
        if (task !== session) return;
        if (error) { clear(); say(error.message); return; }
        task.pending = false;
        task.page = /** @type {Section} */ (read().section);
        if (message) say(message());
        queueMicrotask(drain);
      },
    }, () => { clear(); host.onRender(); });
    // The standalone ops listener locks synchronously after local acceptance. Core waits in report.
    task.saving = !task.pending && host.isReadOnly();
    if (task.saving) host.onSyncChrome();
  }

  function drain() {
    const task = current();
    if (!task || task.pending || task.saving || read().locked) return;
    if (task.undo) {
      clear();
      if (!callbacks.undo()) say('The move could not be undone.');
      return;
    }
    const { page, id, frame, origin, queue } = task;
    const next = queue.shift();
    if (!next) return;
    const { key, group } = next;
    const fields = host.getFields?.();
    const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    const from = page.blocks.findIndex(block => block.id === id), to = from + step;
    const name = stepName(page.blocks[from], undefined, fields);
    const ops = step ? reorderArticle(page, id, to, run.preview ?? page, origin)
      : moveByKey(page, frame, [id], { key }, fields).ops;
    if (!ops.length) {
      say(step ? `${name} is already the ${step < 0 ? 'first' : 'last'} block.`
        : stuckSaid(page, [id], { key }, fields));
      if (queue.length) queueMicrotask(drain);
      return;
    }
    const label = `Moved ${name}`;
    const batch = run.take(page);
    send(task, label, [...(batch?.ops ?? []), ...ops], group, () =>
      step ? `${label}. Block ${to + 1} of ${page.blocks.length}.`
        : moveSaid(task.page, frame, [id], false, fields, page, task.page));
  }

  function cancelWaiting() {
    const task = current();
    if (!task?.queue.length) return false;
    task.queue.length = 0;
    gesture.end();
    host.onSyncChrome();
    say('Cancelled waiting moves.');
    return true;
  }

  const input = {
    clear, end: gesture.end,
    finish() {
      const { section } = read();
      const batch = run.take(section);
      if (!batch || !section) return;
      if (!batch.ops.length) { host.onSyncChrome(); return; }
      if (host.isReadOnly()) { host.onRender(); return; }
      const task = batch.chord === 'move' && current();
      if (task) send(task, batch.label, batch.ops, gesture.group ?? Symbol());
      else commit(section, batch.label, batch.ops, 'key', true, undefined, () => host.onRender());
    },
    undoTitle() {
      if (!session || session.undo || !read().locked) return '';
      if (session.queue.length) return 'Undo cancel waiting moves';
      return session.pending || session.saving ? 'Undo move after saving' : '';
    },
    undo() {
      gesture.end();
      if (cancelWaiting()) return true;
      if (run.preview && current()) input.finish();
      const task = current();
      if (!task || !(task.pending || task.saving)) return false;
      task.undo = true;
      host.onSyncChrome();
      say('Undo after saving.');
      return true;
    },
    release(/** @type {Key} */ ev) {
      if (ev.key === 'Alt' && !ev.altKey) gesture.end();
      run.release(ev);
    },
    resume(/** @type {boolean} */ failed) {
      if (failed) {
        if (session?.undo) say('Save failed. The move has not been undone.');
        clear();
        return;
      }
      if (session?.saving) {
        session.saving = false;
        host.onSyncChrome();
        queueMicrotask(drain);
      }
    },
    handleKey(/** @type {Key} */ ev) {
      if (ev.key === 'Escape' && cancelWaiting()) return true;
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
      const task = current() ?? start();
      if (!task || (read().locked && !task.pending && !task.saving)) return false;
      if (task.undo) { say('Wait for Undo to finish.'); return true; }
      const horizontal = ev.key === 'ArrowLeft' || ev.key === 'ArrowRight';
      const preview = horizontal && (!gesture.group || run.preview) && !task.pending && !task.saving
        && !task.queue.length;
      const group = gesture.touch();
      if (preview) return false;
      task.queue.push({ key: ev.key, group });
      if (task.pending || task.saving) host.onSyncChrome();
      drain();
      return true;
    },
  };
  return input;
}
