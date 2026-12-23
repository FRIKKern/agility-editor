// When an arrow on lifted or growing article blocks is not taken, as it would lay them over other words, and what to do
// instead. A plain move has its own last look (../canvas/covered.js).
import { articleFlow } from '../canvas/article-flow.js';
import { partName } from '../canvas/article-said.js';
import { isArrow } from '../core/keys/lift.js';
import { keyChord } from './key-run.js';
import { covers, moveByKey } from './keyboard.js';

/** @import { Section } from '../model/types.js' */
/** @import { Key } from './keyboard.js' */

/** @param {import('./host-local.js').ControllerHost} host
 * @param {() => boolean} allowed whether the host takes a new order, and nothing is lifted
 * @param {import('./host-local.js').SayNote} say */
export function liftRules(host, allowed, say) {
  const fixed = () => say("The selected blocks can't be moved up or down together here.",
    { short: "They can't move up or down together here." });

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
    else say(stop + ' Drop them with Space. Then Alt+Up or Alt+Down moves them past a block.',
      { section: page, short: 'They would cover other words there.', keys: true });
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
    if (!many) say(`${partName(page, ids, fields)} can't grow here. It would cover another block.`,
      { short: "Can't grow here." });
    else if (allowed()) say('Alt+Up or Alt+Down moves the selected blocks together.',
      { section: page, short: 'Alt+Up or Alt+Down moves them.' });
    else fixed();
    return true;
  }

  return {
    held, fixed,
    /** The same before anything is lifted; and it notes what the blocks may do, in case this key lifts them.
     * @param {Key} ev @param {Section} page @param {string} frame @param {string[]} ids */
    grows(ev, page, frame, ids) {
      if (refused(ev, page, frame, ids)) return true;
      lift = ids.length > 1 && articleFlow(page, frame, ids) ? { allowed: allowed(), left: false } : null;
      return false;
    },
  };
}
