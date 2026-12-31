// An app says yes to a move after the editor gave it up (host-local.js, `giveUp`): the move is stored, so the page
// shows it too, if it still fits there. A no that comes so late changes nothing more.
import { afterPress } from '../canvas/open-form.js';
import { resolvePlaces } from '../canvas/grid.js';
import { answeredSaid, lastPlaces, laterParts, refusedSaid, storedAt } from './move-said.js';

/** An editor that an app put on the canvas (open-words.js). */
export const OWN_BOX = '[data-slot=agility-canvas] [data-agility-unsaved]';
/** What a pointer has in the hand. */
const IN_HAND = '[data-held], [data-slot=agility-ghost]';

/** Puts the move in, by `rev` if there is one. `shown`: it is in the page. `stopped`: another, that the author was
 * making, is not.
 * @typedef {(post: import('./commit.js').PostEvent, rev?: string) => { shown: boolean, stopped: boolean }} Late */

/** A step on its way. `move`: the name of a move or a new size. While it waited, a save ended (`over`: tells of it) or
 * the app gave new revisions: `held`, which `set` takes, and `fields`. `take`: takes them, `timer`: gives the move up.
 * `missed`: it is given up, but its answer is still heard. What `turns` was then. `late`: puts it in after that.
 * `nth`: of all sent. `ids`: what was chosen. `after`: what was said of it as an earlier one got its yes, and `first`:
 * that one, if it isn't shown.
 * @typedef {{ abort?: (() => any) | null, text?: (reason: string) => void, move?: string, held?: string,
 *   take?: () => void, over?: () => void, set?: (rev: string) => void, fields?: import('./commit.js').FieldRevs,
 *   timer?: ReturnType<typeof setTimeout>, missed?: number, told?: string, after?: string, first?: Pending,
 *   ops?: any[], nth?: number, ids?: string[], late?: Late | null }} Pending */

/** What is true of a step that isn't shown, when nobody can know if the app has stored it: the app saves the page
 * itself, and it said yes, or the page was opened again before it answered. No refusal: the next step doesn't clear it.
 * @param {string} label @param {boolean} [stopped] as in answeredSaid @param {string} [name] of the one copied
 * @returns {[string, string]} */
export function unsureSaid(label, stopped = false, name = '') {
  const { did, what, many } = laterParts(label), it = many ? 'they' : 'it', be = many ? 'are' : 'is';
  const who = what[0].toUpperCase() + what.slice(1), at = `shown where ${it} ${many ? 'were' : 'was'}`;
  const [long, few, see] = did === 'Duplicated'
    ? [many ? `The copies of ${what} aren’t shown, and` : `The copy of ${name || what} isn’t shown, and`,
      `${many ? 'Copies' : 'Copy'} not shown`, `if ${it} ${be} there`]
    : did === 'Resized' ? [`${who} is shown in its old size, and the new size`, 'Shown in its old size', 'how it looks']
      : [`${who} ${be} ${at}, and the move`, at.replace('s', 'S'), `where ${it} ${be}`];
  const ended = stopped ? ' The change you were making was cancelled.' : '';
  return [`${long} may not be stored.${ended} When your work is saved, open the page again to see ${see}.`,
    `${few}, may not be stored.${ended} Save, then open the page again.`];
}

/** @param {import('./host-local.js').ControllerHost} host @param {() => number} epoch
 * @param {ReturnType<typeof import('./commit.js').createOutbox>} settle
 * @param {{ readonly busy: boolean, readonly saves: boolean, readonly turns: number,
 *   fields: import('./commit.js').FieldRevs,
 *   lost: (label: string, more: string, said: typeof refusedSaid) => string }} page `turns`: how many times its
 * revisions have been new. `saves`: the app saves the page itself */
export function lateAnswers(host, epoch, settle, page) {
  /** They wait for another step to end, and for a press on the page. @type {(() => void)[]} */ const owed = [];
  /** Which step (`nth`) last did more than change words, of those the app said yes to, */ let laidOut = 0;
  /** and which one last did that to this block, or to all of a page: '\0' and its name. An app stores steps in the
   * order they were sent, so the last one sent stands. @type {Map<string, number>} */ const touched = new Map();
  function next() {
    while (owed.length && !page.busy) {
      const canvas = host.editor?.querySelector('[data-slot=agility-canvas]');
      if (canvas && afterPress(canvas, next, 'step')) return;
      owed.shift()?.();
    }
  }
  /** Given up, and not answered yet. @type {Set<Pending>} */ const unheard = new Set();
  /** Those that were sent after `req`, with a block of its own. An app that saves the page itself stores what is shown.
   * @param {Pending} req */
  const after = ({ ops, nth }) => page.saves ? [] : [...unheard].filter((each) => each.nth > nth
    && each.ops.some(({ id }) => id && ops.some((op) => op.id === id)));
  /** What is true of a move that got a yes, and can't be shown. If a save of the app's own ended while it waited, it
   * isn't stored: the page was saved without it. An app that saves the page itself may have stored it or not. Any other
   * app stores each step it says yes to. @param {Pending} req @param {boolean} [stopped]
   * @returns {typeof refusedSaid} */
  function unseen(req, stopped) {
    if (req.over) return refusedSaid;
    if (page.saves) return (label) => unsureSaid(label, stopped, placed(req).name);
    return (label) => answeredSaid(label, false, stopped, placed(req), after(req)[0]?.move);
  }
  /** Where the step put its blocks. Where all of a page was set since, it doesn't say. @param {Pending} req */
  function placed({ ops, nth, ids, move }) {
    const stand = ops.filter(({ op, frame }) => op !== 'place' || !(touched.get(`\0${frame}`) > nth));
    return storedAt(/** @type {any} */ (host.editor)?.section, stand, ids, host.getFrame(), /^Resized/.test(move),
      host.getFields?.());
  }
  /** The app said yes to a step. The order on a phone, a rule or a style moves no block.
   * @param {{ op: string, id?: string, frame?: string, block?: { id: string } }[]} ops @param {number} nth */
  function laid(ops, nth) {
    for (const { op, id, frame, block } of ops) if (op !== 'patch-block') {
      const key = op === 'pin-frame' ? `\0${frame}` : id ?? block?.id;
      laidOut = nth;
      if (key) touched.set(key, nth);
    }
  }
  /** Whether a step sent later did that to one of its blocks, or to every page it has places on.
   * @param {Parameters<typeof laid>[0]} ops @param {number} nth */
  function undone(ops, nth) {
    const since = (/** @type {string | undefined} */ key) => touched.get(key) > nth;
    const places = ops.filter(({ op }) => op === 'place');
    return ops.some(({ id, block }) => since(id ?? block?.id))
      || (places.length > 0 && places.every(({ frame }) => since(`\0${frame}`)));
  }
  /** It goes in as if in time. But if the revisions have been new since it was given up, the page keeps those: a step
   * that went in meanwhile can be newer than the answer. If it isn't, the next step is refused, and nothing that is
   * stored is written over. If a step sent later has moved something, the move stays out. Was it this block, or is it
   * gone, it can't be known what is stored, and the author has been told that no answer came. If not, it is told. One
   * sent before it, that got its yes late too, doesn't keep it out. And one sent later that has no answer is told of.
   * @param {Pending} req
   * @param {number} at @param {string} rev @param {import('./commit.js').FieldRevs} fields */
  function put(req, at, rev, fields) {
    const { move, missed, ops, nth, late } = req;
    const tell = (/** @type {string} */ text, /** @type {Pending} */ first = undefined) => {
      for (const each of after(req)) Object.assign(each, { after: text, first });
    };
    if (at !== epoch() || !move || !late) return;
    const passed = laidOut > nth;
    if (passed && undone(ops, nth)) return;
    if (!passed) laid(ops, nth);
    if (passed || host.editor?.querySelector(OWN_BOX)) {
      tell(page.lost(move, '', unseen(req)), req);
      return;
    }
    const fresh = missed === page.turns, was = page.fields;
    const hand = !!host.editor?.querySelector(IN_HAND);
    settle(at, (post) => {
      // Before it is drawn: that can send words, and they go by the new revision.
      if (fresh) page.fields = fields;
      const done = late(post, fresh ? rev : undefined);
      if (!done.shown) page.fields = was;
      if (at !== epoch()) return;
      if (!done.shown) { tell(page.lost(move, '', unseen(req, done.stopped)), req); return; }
      const stopped = done.stopped || hand, next = after(req)[0]?.move;
      const [text, short] = answeredSaid(move, true, stopped, placed(req), next);
      host.onSay?.(text, { short,
        ...(stopped || next ? { beside: true, aside: true } : { over: req.after ?? req.told }) });
      tell(text);
    });
  }
  return { next, unseen, laid, miss: (/** @type {Pending} */ req) => unheard.add(req),
    /** Its no came after it was given up, so it isn't true any more that no answer came. An earlier move that is stored
     * and not shown is still told of. Nothing is said of a block that has been moved since, or that another step has no
     * answer for yet. @param {Pending} req @param {number} at */
    no(req, at) {
      unheard.delete(req);
      if (at !== epoch()) return;
      const own = !req.after, of = own ? req : req.first, gone = !of || undone(of.ops, of.nth);
      if (own && (gone || [...unheard].some(({ ids }) => ids.some((id) => req.ids.includes(id))))) return;
      const [text, short] = gone ? [''] : (own ? refusedSaid : unseen(of))(of.move);
      host.onSay?.(text, { short, beside: true, over: req.after ?? req.told });
      if (!own && !gone) for (const each of after(of)) each.after = text;
    },
    /** The page is opened again while a step waits. What is said of it on the page that came, or null if that shows it.
     * If it wasn't sent, or a save ended while it waited, it isn't stored. Else the app may still store it.
     * @param {Pending | null} req @param {any} was @returns {(now: any) => typeof refusedSaid | null} */
    reopened: (req, was) => (now) => {
      if (!req || req.over) return refusedSaid;
      const { ops, ids } = req, made = ops.flatMap(({ op, block }) => op === 'insert-after' ? [block.id] : []);
      const own = lastPlaces(ops).filter(({ id }) => (made.length ? made : ids).includes(id));
      const at = (/** @type {any} */ page, /** @type {string} */ frame, /** @type {string} */ id) =>
        `${resolvePlaces(page, frame)[id]?.area}`;
      if (own.length && own.every(({ frame, id, area }) => at(now, frame, id) === `${area}`)) return null;
      const still = own.every(({ frame, id }) => at(now, frame, id) === at(was, frame, id));
      const { name } = storedAt(was, ops, ids, 'wide', false, host.getFields?.());
      return still ? (label) => unsureSaid(label, false, name) : refusedSaid;
    },
    /** @param {Parameters<typeof put>} answer */
    add(...answer) {
      unheard.delete(answer[0]);
      owed.push(() => put(...answer));
      next();
    } };
}
