// The page answers while a block is carried. In Fluid Editor the place a block will get is drawn at its full size all
// the way, and the grid grows and shrinks with it (updateMove, app/src/editor.js:2268): let go, and nothing is new.
// An article has no free cells to show that in, so here the others make room for the block, and the place it will get
// stands open between them, as large as the block. Where they go is read off the page after the drop, drawn out of
// sight (drop-shown.js), so letting go moves nothing but the block in the hand. Only what is seen: nothing is stored.
import { reorderArticle } from './article-flow.js';
import { SOFT } from './feel.js';
import { canvasBlocks } from './roving.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
/** Round the words on the sheet in the hand (held-blocks.js), and so in the place it leaves, in px. */
export const AIR = { side: 16, above: 12 };

/** The open place: a tint and an edge of the page's own ink, each with its own strength, so that no colour is mixed
 * here. It never reaches out of the block's own box, where its neighbour would cut it off.
 * @param {Document} doc @param {Edges} box the block's own @param {Edges} at what is seen of it */
export function openPlace(doc, box, at) {
  const place = doc.createElement('div');
  place.dataset.slot = 'agility-place';
  place.setAttribute('aria-hidden', 'true');
  const left = at.left - AIR.side - box.left, right = at.right + AIR.side - box.left;
  const top = Math.max(0, at.top - AIR.above - box.top), bottom = Math.min(box.bottom, at.bottom + AIR.above) - box.top;
  place.style.cssText = 'position:absolute;pointer-events:none;box-sizing:border-box;'
    + `width:${right - left}px;height:${bottom - top}px`;
  for (const look of ['background:var(--ui-ring-border);opacity:.055', 'border:1px solid var(--ui-ring-border);opacity:.2']) {
    const part = doc.createElement('div');
    part.style.cssText = `position:absolute;inset:0;box-sizing:border-box;border-radius:10px;${look}`;
    place.append(part);
  }
  return { place, left, top };
}

/** @typedef {ReturnType<typeof holdRoom>} Room */
/** Begins when a block is in the hand, and before anything has moved.
 * @param {HTMLElement} canvas @param {import('./pointer.js').Press} press
 * @param {(ops: any[]) => Map<string, Box> | null} after where every block stands on the page once `ops` are made */
export function holdRoom(canvas, press, after) {
  const { context: { section, ids, frame }, blockId } = press, nodes = canvasBlocks(canvas);
  const win = canvas.ownerDocument.defaultView, from = canvas.getBoundingClientRect();
  const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
  const held = nodes.filter((node) => ids.includes(idOf(node)));
  /** Where they stand with nothing carried: what the hand passes is counted from there, never from where they have
   * gone to, or they would go back and forth under it. @type {Map<Element, { top: number, height: number }>} */
  const rest = new Map(nodes.map((node) => {
    const { top, height } = node.getBoundingClientRect();
    return [node, { top: top - from.top, height }];
  }));
  const places = held.map((node) => {
    const box = node.getBoundingClientRect(), seen = node.firstElementChild?.getBoundingClientRect() ?? box;
    const { place, left, top } = openPlace(canvas.ownerDocument, box, seen);
    // Under every block, and over the page's paper: as they go, they uncover it.
    place.style.zIndex = '-1';
    place.style.left = `${box.left - from.left - canvas.clientLeft + left}px`;
    place.style.top = `${box.top - from.top - canvas.clientTop + top}px`;
    return { id: idOf(node), place };
  });
  const old = held.map(({ style }) => ({ background: style.background, zIndex: style.zIndex, boxShadow: style.boxShadow }));
  // What was taken leaves an open place, and the others go over where it stood.
  for (const { style } of held) Object.assign(style, { background: 'none', zIndex: '0', boxShadow: 'none' });
  for (const node of nodes) node.style.transition = `transform ${SOFT.makeRoom}ms ${SOFT.ease}`;
  for (const { place } of places) canvas.append(place);
  canvas.dataset.carrying = '';

  const dots = win?.devicePixelRatio || 1, whole = (/** @type {number} */ at) => Math.round(at * dots) / dots;
  /** @type {Map<number, Map<string, Box> | null>} */ const known = new Map();
  /** @type {Map<string, Box> | null | undefined} */ let home;
  /** @type {number | null} */ let now = null;

  /** @param {number} index the slot in the article */
  function pageWith(index) {
    if (!known.has(index)) {
      const ops = reorderArticle(section, ids, index, frame, blockId);
      known.set(index, ops.length ? after(ops) : null);
    }
    return known.get(index);
  }

  // The page out of sight is drawn while the paper comes in under the words, and not later, as the first one makes room.
  win?.setTimeout(() => { if (now === null) home ??= after([]); }, 0);

  return {
    rest,
    /** Makes room at `index`, or closes it again. @param {number | null} index */
    open(index) {
      if (index === now) return;
      now = index;
      const next = index === null ? null : pageWith(index);
      if (next) home ??= after([]);
      const way = (/** @type {string} */ id) => {
        const a = home?.get(id), b = next?.get(id);
        const x = a && b ? whole(b.x - a.x) : 0, y = a && b ? whole(b.y - a.y) : 0;
        return x || y ? `translate(${x}px, ${y}px)` : '';
      };
      for (const node of nodes) if (!held.includes(node)) node.style.transform = way(idOf(node)) || 'none';
      for (const { id, place } of places) place.style.transform = way(id);
    },
    /** A picture on the page has got its size: what is known no longer holds. */
    forget() { known.clear(); home = undefined; now = null; },
    /** All is as it was before, at once: what was seen of it is known by then, and slides (held-blocks.js). */
    end() {
      for (const node of nodes) Object.assign(node.style, { transition: '', transform: '' });
      held.forEach(({ style }, i) => { Object.assign(style, old[i]); });
      for (const { place } of places) place.remove();
      delete canvas.dataset.carrying;
    },
  };
}
