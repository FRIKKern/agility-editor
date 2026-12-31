// An app says yes to a move after the editor gave it up (host-local.js, `giveUp`): the move is stored, so the page
// shows it too, if it still fits there. A no that comes so late changes nothing more.
import { afterPress } from '../canvas/open-form.js';
import { answeredSaid, refusedSaid, unansweredSaid } from './move-said.js';

/** An editor that an app put on the canvas (open-words.js). */
export const OWN_BOX = '[data-slot=agility-canvas] [data-agility-unsaved]';
/** What a pointer has in the hand. */
const IN_HAND = '[data-held], [data-slot=agility-ghost]';

/** Puts the move in, by `rev` if there is one. `shown`: it is in the page. `stopped`: another, that the author was
 * making, is not.
 * @typedef {(post: import('./commit.js').PostEvent, rev?: string) => { shown: boolean, stopped: boolean }} Late */

/** @param {import('./host-local.js').ControllerHost} host @param {() => number} epoch
 * @param {ReturnType<typeof import('./commit.js').createOutbox>} settle
 * @param {{ readonly busy: boolean, readonly saves: boolean, turns: number,
 *   fields: import('./commit.js').FieldRevs,
 *   lost: (label: string, more: string, said: typeof refusedSaid) => void }} page `turns`: how many times its revisions
 * have been new. `saves`: the app saves the page itself */
export function lateAnswers(host, epoch, settle, page) {
  /** They wait for another step to end, and for a press on the page. @type {(() => void)[]} */ const owed = [];
  /** What `turns` was when a step last did more than change words, */ let laidOut = 0;
  /** and when one last did that to this block. '': to any. @type {Map<string, number>} */ const touched = new Map();
  function next() {
    while (owed.length && !page.busy) {
      const canvas = host.editor?.querySelector('[data-slot=agility-canvas]');
      if (canvas && afterPress(canvas, next, 'step')) return;
      owed.shift()?.();
    }
  }
  /** What is true of a move that got a yes, and can't be shown. If a save of the app's own ended while it waited, it
   * isn't stored: the page was saved without it. An app that saves the page itself may have stored it or not. Any other
   * app stores each step it says yes to. @param {{ over?: () => void }} req */
  const unseen = ({ over }) => over ? refusedSaid : page.saves ? unansweredSaid : answeredSaid;
  /** Whether those blocks are on the page. @param {string[]} ids */
  const stands = (ids) => ids.every((id) => host.editor?.querySelector(`[data-block-id="${CSS.escape(id)}"]`));
  /** It goes in as if in time. But if the revisions have been new since it was given up, the page keeps those: a step
   * that went in meanwhile can be newer than the answer. If it isn't, the next step is refused, and nothing that is
   * stored is written over. If something has been moved since, the move stays out. Was it this block, or is it gone,
   * it can't be known what is stored, and the author has been told that no answer came. If not, it is told.
   * @param {{ move?: string, missed?: number, told?: string, ids?: string[], late?: Late | null,
   *   over?: () => void }} req
   * @param {number} at @param {string} rev @param {import('./commit.js').FieldRevs} fields */
  function put({ move, missed, told, ids = [], late, over }, at, rev, fields) {
    if (at !== epoch() || !move || !late) return;
    const passed = laidOut > missed;
    if (passed && (['', ...ids].some((id) => touched.get(id) > missed) || !stands(ids))) return;
    if (passed || host.editor?.querySelector(OWN_BOX)) {
      const said = unseen({ over });
      if (said !== unansweredSaid) page.lost(move, '', said);
      return;
    }
    const fresh = missed === page.turns, was = page.fields;
    const hand = !!host.editor?.querySelector(IN_HAND);
    settle(at, (post) => {
      // Before it is drawn: that can send words, and they go by the new revision.
      if (fresh) page.fields = fields;
      const done = late(post, fresh ? rev : undefined);
      if (done.shown) {
        page.turns += 1;
        for (const id of ids) touched.set(id, laidOut = page.turns);
      } else page.fields = was;
      if (at !== epoch()) return;
      const stopped = done.stopped || (done.shown && hand);
      const [text, short] = answeredSaid(move, done.shown, stopped);
      host.onSay?.(text, { short, ...(done.shown && !stopped ? { over: told } : { beside: true, aside: true }) });
    });
  }
  return { next, unseen,
    /** A step went in. @param {{ op: string, id?: string }[]} ops */
    laid(ops) {
      for (const { op, id = '' } of ops) if (op !== 'patch-block') {
        laidOut = page.turns;
        if (op !== 'insert-after') touched.set(id, laidOut);
      }
    },
    /** @param {Parameters<typeof put>} answer */
    add(...answer) {
      owed.push(() => put(...answer));
      next();
    } };
}
