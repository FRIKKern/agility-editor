// The page answers while a block is carried. In Fluid Editor the place a block will get is drawn at its full size all
// the way, and the grid grows and shrinks with it (updateMove, app/src/editor.js:2268): let go, and nothing is new.
// An article has no free cells to show that in, so here the others make room, and the place stands open between them.
// Where they go is read off the page after the drop, drawn out of sight (drop-shown.js). No words lie under what is in
// the hand: the page parts for it as far as it must, and a block it is carried past goes over it (past-the-hand.js).
// Only what is seen: nothing is stored. All is counted in numbers from where the blocks stood, so a hand that moves
// makes the browser lay out nothing.
import { reorderArticle } from './article-flow.js';
import { ABOVE } from './card.js';
import { DRAG } from './motion.js';
import { openPlace } from './open-place.js';
import { gliding } from './past-the-hand.js';
import { standing } from './standing.js';

/** @typedef {import('./card.js').Edges} Edges */
/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('./past-the-hand.js').Way} Way */
/** The least air between the sheet in the hand and the words beside it, in px. */
const CLEAR = 4;
/** @type {Way} */ const NONE = { x: 0, y: 0 };

/** Whether `ids` stand together. With others between them they can't be carried through the page as one.
 * @param {import('../model/types.js').Section} section @param {string[]} ids */
export function together({ blocks }, ids) {
  const at = blocks.flatMap(({ id }, i) => ids.includes(id) ? [i] : []);
  return at[at.length - 1] - at[0] === at.length - 1;
}

/** @typedef {ReturnType<typeof holdRoom>} Room */
/** Begins when blocks are in the hand, and before anything has moved.
 * @param {HTMLElement} canvas @param {import('./pointer.js').Press} press @param {HTMLElement} above over the hand
 * @param {(ops: any[]) => Map<string, Box> | null} after where every block stands on the page once `ops` are made
 * @param {() => void} changed the page has got another size by itself, and `after` has to be told */
export function holdRoom(canvas, press, above, after, changed) {
  const { context: { section, ids, frame }, blockId } = press, win = canvas.ownerDocument.defaultView;
  const order = section.blocks.map(({ id }) => id), index = new Map(order.map((id, i) => [id, i]));
  const own = index.get(blockId) ?? 0, others = order.filter((id) => !ids.includes(id));
  const dots = win?.devicePixelRatio || 1, whole = (/** @type {number} */ at) => Math.round(at * dots) / dots;
  const stand = standing(canvas, () => moving.still(), changed);
  const { stood } = stand, moving = gliding(canvas, above, stood);
  /** @type {Map<number, Map<string, Way> | null>} */ const known = new Map();
  /** @type {Map<string, Box> | null | undefined} */ let home;
  /** The slot in the article, or null at home. @type {number | null | undefined} */ let now;
  /** Which stand over the place, there. */ let first = over(null);
  let down = 0, stale = false;

  const places = ids.flatMap((id) => {
    const from = stood.get(id);
    if (!from) return [];
    const { place, left, top } = openPlace(canvas.ownerDocument, from.box, from.at);
    // Under every block, and over the page's paper.
    Object.assign(place.style, { zIndex: '-1', left: `${from.box.left + left - canvas.clientLeft}px`,
      top: `${from.box.top + top - canvas.clientTop}px` });
    canvas.append(place);
    return [{ id, place }];
  });
  /** @type {Animation[]} */ let opens = [];

  /** @param {number | null} slot */
  function over(slot) {
    const end = slot === null ? own : slot + Number(slot > own);
    return new Set(others.filter((id) => Number(index.get(id)) < end));
  }

  /** How far each goes from home for `slot`; null when nothing would change, or that can't be told.
   * @param {number} slot */
  function waysTo(slot) {
    home ??= after([]);
    if (!known.has(slot)) {
      const ops = reorderArticle(section, ids, slot, frame, blockId), next = ops.length ? after(ops) : null;
      const before = over(slot);
      const then = [...before, ...order.filter((id) => ids.includes(id)), ...others.filter((id) => !before.has(id))];
      // A block with words that aren't stored yet is higher than it is out of sight, and moves those after it by that.
      const more = (/** @type {string[]} */ all) => {
        let sum = 0;
        return new Map(all.map((id) => {
          const at = sum, { top = 0, bottom = 0 } = stood.get(id)?.box ?? {};
          const by = bottom - top - (home?.get(id)?.height ?? 0);
          if (Math.abs(by) >= 1) sum += by;
          return [id, at];
        }));
      };
      const was = more(order), is = more(then);
      known.set(slot, next && new Map(order.map((id) => {
        const a = home?.get(id), b = next.get(id), by = Number(is.get(id)) - Number(was.get(id));
        return [id, a && b ? { x: whole(b.x - a.x), y: whole(b.y - a.y + by) } : NONE];
      })));
    }
    return known.get(slot) ?? null;
  }
  const waysNow = () => typeof now === 'number' ? waysTo(now) : null;

  /** Puts all where they go, for where the hand is. @param {Set<string>} [passed] the ones that go past the hand: the
   * place is another, and all glide there from as far as they have come */
  function put(passed) {
    const ways = waysNow(), card = stand.around(ids);
    const wayOf = (/** @type {string} */ id) => ways?.get(id) ?? NONE;
    let high = -Infinity, low = Infinity;
    for (const id of others) {
      const at = stood.get(id)?.at;
      if (at && first.has(id)) high = Math.max(high, at.bottom + wayOf(id).y);
      else if (at) low = Math.min(low, at.top + wayOf(id).y);
    }
    // How far the page parts, up and down.
    const up = whole(Math.min(0, card.top - ABOVE - CLEAR + down - high));
    const on = whole(Math.max(0, card.bottom + ABOVE + CLEAR + down - low));
    for (const id of others) {
      const { x, y } = wayOf(id), near = stand.near(id, y), parts = !near ? 0 : first.has(id) ? up : on;
      const glides = passed && (near || stand.near(id, moving.moved.get(id)?.y ?? 0));
      moving.go(id, { x, y: y + parts }, glides ? passed : undefined);
    }
  }

  /** The place goes at once, and comes where it is to be when the others have gone from there. */
  function open() {
    const ways = waysNow();
    for (const one of opens) one.cancel();
    opens = places.flatMap(({ id, place }) => {
      const { x, y } = ways?.get(id) ?? NONE;
      place.style.transform = `translate(${x}px, ${y}px)`;
      return place.animate?.([{ opacity: 0 }, { opacity: 1 }],
        { duration: DRAG.opens, delay: DRAG.makeRoom, easing: DRAG.openEase, fill: 'backwards' }) ?? [];
    });
  }

  return {
    /** What the hand passes is counted from here. */ rest: stand.rest,
    /** The hand has come `y` px down the page. @param {number} y */
    carry(y) {
      down = y;
      if (now !== undefined && home) put();
    },
    /** Makes room at `slot`, or closes it again. @param {number | null} slot @returns {boolean} whether it can */
    open(slot) {
      home ??= after([]);
      if (!home) return false;
      const to = slot === null || !waysTo(slot) ? null : slot, was = first, begins = now === undefined;
      if (to === now && !stale) return true;
      stale = false;
      now = to;
      first = over(to);
      put(new Set(others.filter((id) => was.has(id) !== first.has(id))));
      if (!begins || to !== null) open();
      return true;
    },
    /** What is known of the page after a drop no longer holds: a picture on it has got its size. */
    forget() {
      known.clear();
      home = undefined;
      stale = true;
    },
    /** Whether all are the ones that were there. */
    whole: () => others.every((id) => stood.get(id)?.node.isConnected),
    /** All is as it was before, at once: what was seen of it slides from there (glide.js).
     * @returns {{ was: Map<string, Edges>, open: Map<string, Edges>, past: Set<string> }} in the window: where each
     * goes, the places that stand open, and which are on their way past the hand */
    end() {
      const shut = opens.some((one) => Number(one.currentTime) < DRAG.makeRoom), past = new Set(moving.past.keys());
      const ways = typeof now === 'number' ? known.get(now) : null;
      const was = stand.seen(others, (id) => moving.moved.get(id) ?? NONE);
      const stands = stand.seen(shut ? [] : ids, (id) => ways?.get(id) ?? NONE);
      stand.end();
      moving.end();
      for (const { place } of places) place.remove();
      return { was, open: stands, past };
    },
  };
}
