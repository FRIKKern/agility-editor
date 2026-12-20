// One held Alt gesture can cross multiple writes. Keep directions, never precomputed positions or
// revision fences. Each key is planned against the last accepted section once its save has settled.
import { articleFlow, reorderArticle } from '../canvas/article-flow.js';
import { stepName } from '../model/block-said.js';
import { handleMoveKey, keyChord, moveByKey } from './keyboard.js';
import { moveSaid, stuckSaid } from './move-said.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */
/** @typedef {{ page: Section, origin: Section, frame: string, gen: number, epoch: number, id: string,
 *   pending: boolean, saving: boolean, queue: { key: string, group: symbol }[] }} Session */
/** @param {import('./host-local.js').ControllerHost} host
 * @param {ReturnType<typeof import('./keyboard.js').createKeyRun>} run
 * @param {(base: Section, label: string, ops: import('../canvas/article-flow.js').FlowOp[],
 *   focus: string, arrange: boolean,
 *   target?: import('./commit.js').FocusPlan, rollback?: () => void) => boolean} commit
 * @param {() => { section: Section | null, frame: string, epoch: number, gen: number, ids: string[],
 *   allowed: boolean, locked: boolean, keys: ReturnType<typeof import('./keyboard.js').createKeyboardLift> }} read
 * @param {{ drop: () => void, cancel: () => void, nudge: (next: Section) => void, begin: () => void,
 *   finishKeyRun: () => void, error: (err: unknown, code: string) => object }} callbacks */
export function editorKeys(host, run, commit, read, callbacks) {
  /** @type {Session | null} */ let session = null;
  /** @type {symbol | undefined} */ let held;
  const clear = () => { session = null; held = undefined; };
  const say = text => host.onSay?.(text);

  function current() {
    if (!session) return null;
    const { section, epoch, gen, ids, frame, allowed } = read();
    if (!allowed || section !== session.page || epoch !== session.epoch || gen !== session.gen ||
      ids.length !== 1 || ids[0] !== session.id || frame !== session.frame) clear();
    return session;
  }

  function drain() {
    const task = current();
    if (!task || task.pending || task.saving || read().locked) return;
    const { page, id, frame, origin, queue } = task;
    const next = queue.shift();
    if (!next) {
      if (!held) clear();
      return;
    }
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
    task.pending = true;
    commit(page, label, [...(batch?.ops ?? []), ...ops], 'key', true, {
      group,
      report(error) {
        if (task !== session) return;
        if (error) { clear(); say(error.message); return; }
        task.pending = false;
        task.page = /** @type {Section} */ (read().section);
        say(step ? `${label}. Block ${to + 1} of ${page.blocks.length}.`
          : moveSaid(task.page, frame, [id], false, fields, page, task.page));
        queueMicrotask(drain);
      },
    }, () => { clear(); host.onRender(); });
    // A standalone PUT locks the editor synchronously in its ops listener, following local acceptance.
    task.saving = !task.pending && host.isReadOnly();
  }

  const input = {
    clear,
    release(/** @type {Key} */ ev) {
      if (ev.key === 'Alt' && !ev.altKey) held = undefined;
      run.release(ev);
    },
    resume(/** @type {boolean} */ failed) {
      if (failed) { clear(); return; }
      if (session?.saving) {
        session.saving = false;
        queueMicrotask(drain);
      }
    },
    handleKey(/** @type {Key} */ ev) {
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
        if (!['Shift', 'Alt', 'Control', 'Meta'].includes(ev.key)) held = undefined;
        return false;
      }
      const { section, frame, ids, gen, epoch, allowed, locked } = read();
      let task = current();
      if (task && !held && !task.queue.length && !task.pending && !task.saving) { clear(); task = null; }
      if (!task) {
        if (locked || !section || !allowed || ids.length !== 1 || !['ArrowUp', 'ArrowDown'].includes(ev.key)
          || !articleFlow(section, frame)) return false;
        session = task = { page: section, origin: section, frame, id: ids[0], epoch, gen,
          pending: false, saving: false, queue: [] };
      }
      if (locked && !task.pending && !task.saving) return false;
      held ??= Symbol();
      task.queue.push({ key: ev.key, group: held });
      drain();
      return true;
    },
  };
  return input;
}
