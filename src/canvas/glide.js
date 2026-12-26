// From where the blocks were seen to where they are now: the ones that were let go land, and the others slide.
import { blocksOf, boxOf, contentOf, idOf, isWords, sheetFor } from './card.js';
import { isCalm, MOTION } from './motion.js';
import { openPlace } from './open-place.js';

/** @typedef {import('./card.js').Edges} Edges */
/** Over every block, and over those too. */
const CARRIED = 2147483645, PAST = 2147483646;

/** Where each block is seen. @param {HTMLElement} canvas @returns {Map<string, Edges>} */
export const seen = (canvas) => new Map(blocksOf(canvas).flatMap((node) => {
  const box = boxOf(contentOf(node));
  return box ? [[idOf(node), box]] : [];
}));

/** What runs of each block's way to its place, `fly` from `x` and `y` px off it, and the paper it lies on till then.
 * @type {WeakMap<HTMLElement, { x: number, y: number, fly?: Animation, runs: Animation[], papers: HTMLElement[] }>} */
const landings = new WeakMap();

/** `node` is at its place at once, in its frame and without paper. A hand that takes it again while it lands takes the
 * block alone, and leaves the dashed line. @param {HTMLElement} node */
export function endLanding(node) {
  const { runs = [], papers = [] } = landings.get(node) ?? {};
  landings.delete(node);
  for (const one of runs) one.cancel();
  for (const paper of papers) paper.remove();
}

/** How far from its place what `node` shows is seen right now, while it lands. @param {HTMLElement} node */
export function flown(node) {
  const { x = 0, y = 0, fly } = landings.get(node) ?? {}, left = 1 - (fly?.effect?.getComputedTiming().progress ?? 1);
  return { x: x * left, y: y * left };
}

/** All are read before any is moved, so the page is laid out once.
 * @param {HTMLElement} canvas @param {Map<string, Edges>} was @param {Set<string>} held the ones that land
 * @param {{ land: number, makeRoom: number, sheetGoes?: number, ease: string }} [pace]
 * @param {{ past?: Set<string>, open?: Map<string, Edges> }} [room] `past`: on their way past what is in the hand, and
 * over it. `open`: the places that stand open (soft-room.js) */
export function slide(canvas, was, held, pace = MOTION, { past, open } = {}) {
  const { innerHeight = 0 } = canvas.ownerDocument.defaultView ?? {};
  if (isCalm(canvas.ownerDocument)) return;
  const nodes = blocksOf(canvas);
  // One that is still on its way goes on from where it was seen, to its place, and on its paper if it has that.
  const lands = new Set(nodes.filter((node) => landings.get(node)?.papers.some((paper) => paper.isConnected)));
  nodes.forEach(endLanding);
  const moves = nodes.flatMap((node) => {
    const id = idOf(node), from = was.get(id), content = contentOf(node), to = boxOf(content);
    const box = boxOf(node);
    if (!from || !to || !box || !content.animate) return [];
    const x = from.left - to.left, y = from.top - to.top;
    const near = [from, to].some(({ top, bottom }) => bottom > 0 && top < innerHeight);
    // One that was let go right at its place stays there, but lies on its paper while the others pass.
    const still = Math.hypot(x, y) < 1;
    const carried = held.has(id) || lands.has(node), over = carried || past?.has(id), paper = over && isWords(content);
    return near && (!still || carried)
      ? [{ id, node, content, box, to, x, y, still, carried, over, paper }] : [];
  });
  if (moves.every(({ still }) => still)) return;
  // What lies on paper does so until all have come to rest, or it would be read together with what glides by.
  const rest = Math.max(pace.land, pace.makeRoom), whole = rest + (pace.sheetGoes ?? 0);
  /** Away till then, and back while the paper goes. @param {Keyframe} away @returns {Keyframe[]} */
  const after = (away) => [away, { ...away, offset: rest / whole }];
  for (const { id, node, content, box, to, x, y, still, carried, over, paper } of moves) {
    /** @type {Animation[]} */ const runs = [];
    /** @type {HTMLElement[]} */ const papers = [];
    /** @param {Element} part @param {Keyframe[]} keys @param {number | KeyframeAnimationOptions} how */
    const run = (part, keys, how) => {
      const one = part.animate(keys, how);
      runs.push(one);
      return one;
    };
    const how = { duration: carried ? pace.land : pace.makeRoom, easing: pace.ease };
    const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
    landings.set(node, { x, y, fly: still ? undefined : run(content, fly, how), runs, papers });
    // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
    const clear = { backgroundColor: 'transparent' };
    run(node, [clear, clear], how);
    if (!over) continue;
    const high = { zIndex: past?.has(id) ? PAST : CARRIED };
    run(node, [high, high], whole);
    const stood = carried && open?.get(id);
    if (stood && Math.hypot(stood.left - to.left, stood.top - to.top) < 2) {
      // Its place stays open until it is in it, under its paper.
      const { place, left, top } = openPlace(canvas.ownerDocument, box, to);
      Object.assign(place.style, { zIndex: '-1', left: `${left - node.clientLeft}px`,
        top: `${top - node.clientTop}px` });
      papers.push(place);
      node.append(place);
      const shuts = run(place, [{ opacity: 1 }, { opacity: 0 }], { ...how, fill: 'forwards' });
      shuts.onfinish = shuts.oncancel = () => place.remove();
    }
    if (paper) {
      const sheet = sheetFor(content, to, box, node, carried);
      sheet.style.zIndex = '-1';
      papers.push(sheet);
      node.append(sheet);
      if (!still) run(sheet, fly, how);
      const goes = { duration: pace.sheetGoes, delay: rest, fill: /** @type {const} */ ('forwards') };
      const fades = run(sheet, [{ opacity: 1 }, { opacity: 0 }], goes);
      fades.onfinish = fades.oncancel = () => sheet.remove();
    }
    // The frame round the chosen one and its handles come when it has landed.
    run(node, after({ borderColor: 'transparent', outlineColor: 'transparent', boxShadow: 'none' }), whole);
    for (const part of node.querySelectorAll('[data-resize]')) run(part, after({ opacity: 0 }), whole);
  }
  // So does the line that lies over all blocks (chosen-frame.js).
  if (moves.some(({ carried }) => carried)) {
    for (const line of canvas.querySelectorAll('[data-slot="agility-chosen"]')) {
      line.animate(after({ opacity: 0 }), whole);
    }
  }
}
