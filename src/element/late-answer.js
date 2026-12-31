// An app says yes to a move after the editor gave it up (host-local.js, `giveUp`): the move is stored, so the page
// shows it too, if it still fits there. If not, the author is told. A no that comes so late changes nothing more.
import { afterPress } from '../canvas/open-form.js';
import { answeredSaid } from './move-said.js';

/** An editor that an app put on the canvas (open-words.js). */
export const OWN_BOX = '[data-slot=agility-canvas] [data-agility-unsaved]';
/** What a pointer has in the hand. */
const IN_HAND = '[data-held], [data-slot=agility-ghost]';

/** Puts the move in, by `rev` if there is one. `shown`: it is in the page. `stopped`: another, that the author was
 * making, is not.
 * @typedef {(post: import('./commit.js').PostEvent, rev?: string) => { shown: boolean, stopped: boolean }} Late */

/** @param {import('./host-local.js').ControllerHost} host @param {() => number} epoch
 * @param {ReturnType<typeof import('./commit.js').createOutbox>} settle
 * @param {{ readonly busy: boolean, turns: number, fields: import('./commit.js').FieldRevs }} page `turns`: how many
 * times its revisions have been new */
export function lateAnswers(host, epoch, settle, page) {
  /** They wait for another step to end, and for a press on the page. @type {(() => void)[]} */ const owed = [];
  function next() {
    while (owed.length && !page.busy) {
      const canvas = host.editor?.querySelector('[data-slot=agility-canvas]');
      if (canvas && afterPress(canvas, next, 'step')) return;
      owed.shift()?.();
    }
  }
  /** It goes in as if in time. But if the revisions have been new since it was given up, the page keeps those: a step
   * that went in meanwhile can be newer than the answer. If it isn't, the next step is refused, and nothing that is
   * stored is written over.
   * @param {{ move?: string, missed?: number, told?: string, late?: Late | null }} req @param {number} at
   * @param {string} rev @param {import('./commit.js').FieldRevs} fields */
  function put({ move, missed, told, late }, at, rev, fields) {
    if (at !== epoch() || !move || !late) return;
    const fresh = missed === page.turns, was = page.fields;
    const own = !!host.editor?.querySelector(OWN_BOX), hand = !!host.editor?.querySelector(IN_HAND);
    settle(at, (post) => {
      // Before it is drawn: that can send words, and they go by the new revision.
      if (fresh && !own) page.fields = fields;
      const done = own ? { shown: false, stopped: false } : late(post, fresh ? rev : undefined);
      if (done.shown) page.turns += 1; else page.fields = was;
      if (at !== epoch()) return;
      const stopped = done.stopped || (done.shown && hand);
      const [text, short] = answeredSaid(move, done.shown, stopped);
      host.onSay?.(text, { short, ...(done.shown && !stopped ? { over: told } : { beside: true, aside: true }) });
    });
  }
  return { next,
    /** @param {Parameters<typeof put>} answer */
    add(...answer) {
      owed.push(() => put(...answer));
      next();
    } };
}
