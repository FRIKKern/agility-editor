// From where the blocks were seen to where they are now: the ones that were let go land, and the others slide.
import { blocksOf, boxOf, contentOf, idOf, isWords, sheetFor } from './card.js';
import { isCalm, MOTION } from './motion.js';

/** @typedef {import('./card.js').Edges} Edges */
/** Over every block. */
const CARRIED = 2147483645;

/** Where each block is seen. @param {HTMLElement} canvas @returns {Map<string, Edges>} */
export const seen = (canvas) => new Map(blocksOf(canvas).flatMap((node) => {
  const box = boxOf(contentOf(node));
  return box ? [[idOf(node), box]] : [];
}));

/** What runs of each block's way to its place, and the paper it lies on till then.
 * @type {WeakMap<HTMLElement, { runs: Animation[], papers: HTMLElement[] }>} */
const landings = new WeakMap();

/** `node` is at its place at once, in its frame and without paper. A hand that takes it again while it lands takes the
 * block alone, and leaves the dashed line. @param {HTMLElement} node */
export function endLanding(node) {
  const { runs = [], papers = [] } = landings.get(node) ?? {};
  landings.delete(node);
  for (const one of runs) one.cancel();
  for (const paper of papers) paper.remove();
}

/** All are read before any is moved, so the page is laid out once.
 * @param {HTMLElement} canvas @param {Map<string, Edges>} was @param {Set<string>} held the ones that land
 * @param {{ land: number, makeRoom: number, sheetGoes?: number, ease: string }} [pace] */
export function slide(canvas, was, held, pace = MOTION) {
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
    const carried = held.has(id) || lands.has(node), paper = carried && isWords(content);
    return near && (!still || carried) ? [{ id, node, content, box, to, x, y, still, carried, paper }] : [];
  });
  if (moves.every(({ still }) => still)) return;
  // What lies on paper does so until all have come to rest, or it would be read together with what glides by.
  const rest = Math.max(pace.land, pace.makeRoom), whole = rest + (pace.sheetGoes ?? 0);
  /** Away till then, and back while the paper goes. @param {Keyframe} away @returns {Keyframe[]} */
  const after = (away) => [away, { ...away, offset: rest / whole }];
  for (const { node, content, box, to, x, y, still, carried, paper } of moves) {
    /** @type {Animation[]} */ const runs = [];
    /** @type {HTMLElement[]} */ const papers = [];
    landings.set(node, { runs, papers });
    /** @param {Element} part @param {Keyframe[]} keys @param {number | KeyframeAnimationOptions} how */
    const run = (part, keys, how) => {
      const one = part.animate(keys, how);
      runs.push(one);
      return one;
    };
    const how = { duration: carried ? pace.land : pace.makeRoom, easing: pace.ease };
    const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
    if (!still) run(content, fly, how);
    // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
    const clear = { backgroundColor: 'transparent' };
    run(node, [clear, clear], how);
    if (!carried) continue;
    const high = { zIndex: CARRIED };
    run(node, [high, high], whole);
    if (paper) {
      const sheet = sheetFor(content, to, box, node);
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
