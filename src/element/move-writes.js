// History belongs to the document. Only waiting directions belong to the current selection.
// Each action is planned against the live section and revision when its write can start.

import { unconfirmed } from './move-said.js';

/** @typedef {{ key: string, group: symbol, id: string, frame: string }} Direction */
/** @typedef {'undo' | 'redo'} Side */
const title = side => side === 'undo' ? 'Undo' : 'Redo';

/** @param {import('./host-local.js').ControllerHost} host
 * @param {() => boolean} locked @param {(side: Side, queued?: boolean) => boolean} take
 * @param {(move: Direction) => void} move @param {() => void} end */
export function moveWrites(host, locked, take, move, end) {
  /** @type {Direction[]} */ const waiting = [];
  /** @type {Side[]} */ const history = [];
  /** @type {Side | 'move' | null} */ let active = null;
  let saving = false;
  const say = text => host.onSay?.(text, { aside: true });
  // A local acceptance unlocks before rendering. A blur or ops listener can already undo again
  // synchronously, even though the outer action still has to finish publishing its events.
  const pending = () => saving || history.length > 0 ||
    (locked() && (active !== null || (!host.isReadOnly() && host.getContract?.() === '0.2')));

  // An Undo or Redo that was on its way ends without being taken: an open text it would have closed stays.
  const lost = () => host.onStep?.(false);

  function clear() {
    end();
    lost();
    if (history.length || active === 'undo' || active === 'redo') say('');
    waiting.length = history.length = 0;
    active = null;
    saving = false;
  }

  function drain() {
    if (locked() || saving || active) return;
    const side = history.shift();
    if (side) {
      if (take(side, true)) return;
      lost();
      if (history.length) queueMicrotask(drain);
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

  function cancelled() {
    const names = [...new Set(history.map(title))].join(' and ');
    const count = history.length;
    return count ? `Cancelled ${count} queued ${names} ${count === 1 ? 'request' : 'requests'}.` : '';
  }

  function reject(/** @type {string} */ reason) {
    const message = [reason, cancelled()].filter(Boolean).join(' ');
    clear();
    if (message) say(message);
  }

  const behind = () => [waiting.length ? 'Cancelled waiting moves.' : '', cancelled()].filter(Boolean).join(' ');

  /** The step on its way is over, and what waited for it goes too. Says what that was. */
  function drop() {
    const message = behind();
    clear();
    return message;
  }

  /** An app said no to a step. It says so before the save fails (finish), which would only say that moves which wait
   * are cancelled. @param {string} no @param {string} short @param {string} reason the app's */
  function refuse(no, short, reason) {
    host.onSay?.([no, drop(), reason].filter(Boolean).join(' '), { short, beside: true, aside: true });
  }

  function finish(failed) {
    if (failed) {
      // When saving is set, the standalone draft already includes the active action.
      if (saving && (active === 'undo' || active === 'redo')) reject(`The ${active} was not saved.`);
      else if (saving && active === 'move' && history[0] === 'undo')
        reject('Save failed. The move has not been undone.');
      else if (waiting.length) reject('Save failed. Cancelled waiting moves.');
      else reject(history.length ? 'Save failed.' : '');
      return;
    }
    active = null;
    saving = false;
    if (history.length || waiting.length) queueMicrotask(drain);
  }

  return {
    clear, cancelWaiting, drain, drop, reject, refuse,
    cancel() {
      if (!history.length) return cancelWaiting();
      const message = cancelled();
      history.length = 0;
      lost();
      host.onSyncChrome();
      say(message);
      return true;
    },
    get saving() { return saving; },
    get historyPending() { return history.length > 0; },
    get waiting() { return waiting.length > 0; },
    /** What goes if the page is opened again now, in words: an Undo or a Redo without an answer, and what waits. */
    goes: () => [active === 'undo' || active === 'redo' ? unconfirmed(title(active)) : '', behind()]
      .filter(Boolean).join(' '),
    begin(/** @type {Side | 'move'} */ action) { active = action; },
    // Standalone locks the editor from its ops listener until the PUT completes.
    // Core has already advanced its revision by the time the submission settles.
    settled(/** @type {boolean} */ failed) {
      if (!failed && host.isReadOnly()) {
        saving = true;
        host.onSyncChrome();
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
    // A save lock lets the toolbar queue a request. Only a waiting request changes the step's name.
    undoTitle(/** @type {string} */ step) {
      if (!locked()) return '';
      if (waiting.length) return 'Undo cancel waiting moves';
      if (!pending()) return '';
      return history.length ? 'Undo after saving' : step;
    },
    redoTitle(/** @type {string} */ step) {
      if (!locked() || (active !== 'undo' && !history.includes('undo'))) return '';
      return history.length ? 'Redo after saving' : step;
    },
    request(/** @type {Side} */ side) {
      if (waiting.length) {
        lost(); // it only cancels them
        if (side === 'undo') return cancelWaiting();
        say('Finish saving the moves before using Redo.');
        return true;
      }
      if (!pending()) {
        if (locked()) say(`Cannot use ${title(side)} while the editor is locked.`);
        return take(side);
      }
      history.push(side);
      host.onSyncChrome();
      const count = history.filter(step => step === side).length;
      say(`${title(side)}${count > 1 ? ' ' + count : ''} after saving.`);
      return true;
    },
  };
}
