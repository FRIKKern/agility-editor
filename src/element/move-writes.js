// The write belongs to the document. Only waiting directions belong to the current selection.
// The caller supplies the live section and revision when each request reaches the front.

/** @typedef {{ key: string, group: symbol, id: string, frame: string }} Direction */
/** @param {import('./host-local.js').ControllerHost} host
 * @param {() => boolean} locked @param {() => boolean} undo
 * @param {(move: Direction) => void} move @param {() => void} end */
export function moveWrites(host, locked, undo, move, end) {
  /** @type {Direction[]} */ const waiting = [];
  const say = text => host.onSay?.(text);
  let undos = 0, moving = false, undoing = false, saving = false;

  function clear() {
    end();
    waiting.length = undos = 0;
    moving = undoing = saving = false;
  }

  function drain() {
    if (locked() || saving || moving || undoing) return;
    if (undos) {
      undos--;
      undoing = true;
      if (!undo()) {
        clear();
        say('There is no saved move left to undo.');
      }
      return;
    }
    const next = waiting.shift();
    if (next) move(next);
  }

  function cancelWaiting() {
    if (!waiting.length) return false;
    waiting.length = 0;
    end();
    host.onSyncChrome();
    say('Cancelled waiting moves.');
    return true;
  }

  function finish(failed) {
    if (failed) {
      if (undos || undoing) say('Save failed. The move has not been undone.');
      else if (waiting.length) say('Save failed. Cancelled waiting moves.');
      clear();
    } else {
      moving = undoing = saving = false;
      if (undos || waiting.length) queueMicrotask(drain);
    }
  }

  return {
    clear, cancelWaiting, drain,
    get saving() { return saving; },
    get undoing() { return undoing || undos > 0; },
    get waiting() { return waiting.length > 0; },
    begin() { moving = true; },
    // Standalone commits synchronously, then its ops listener locks the editor until the PUT completes.
    // Core has already advanced its revision by the time the submission settles.
    settled(/** @type {boolean} */ failed) {
      if (!failed && host.isReadOnly()) {
        saving = true;
        if (moving || waiting.length) host.onSyncChrome();
      } else finish(failed);
    },
    resume(/** @type {boolean} */ failed) {
      if (!saving) return;
      finish(failed);
      host.onSyncChrome();
    },
    enqueue(/** @type {Direction} */ next) {
      waiting.push(next);
      if (locked()) host.onSyncChrome();
      drain();
    },
    undoTitle() {
      if (!locked()) return '';
      if (waiting.length) return 'Undo cancel waiting moves';
      return moving || undoing || undos ? 'Undo move after saving' : '';
    },
    undo() {
      if (cancelWaiting()) return true;
      if (!moving && !undoing && !undos) return false;
      undos++;
      host.onSyncChrome();
      say('Undo after saving.');
      return true;
    },
  };
}
