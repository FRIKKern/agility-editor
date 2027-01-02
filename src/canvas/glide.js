// From where the blocks were seen to where they are now: the ones that were let go land, and the others slide.
import { blocksOf, boxOf, contentOf, idOf, isWords, sheetFor } from './card.js';
import { DRAG, isCalm, MOTION } from './motion.js';

/** @typedef {import('./card.js').Edges} Edges */
/** Over every block. */
const CARRIED = 2147483645;

/** Where each block is seen. @param {HTMLElement} canvas @returns {Map<string, Edges>} */
export const seen = (canvas) => new Map(blocksOf(canvas).flatMap((node) => {
  const box = boxOf(contentOf(node));
  return box ? [[idOf(node), box]] : [];
}));

/** What runs of a block's way to its place, the paper it lies on till then, and what takes that away.
 * @typedef {{ runs: Animation[], papers: HTMLElement[], fades?: Animation }} Landing */
/** @type {WeakMap<HTMLElement, Landing>} */
const landings = new WeakMap();

/** @param {HTMLElement} node */
const onPaper = (node) => landings.get(node)?.papers.some((paper) => paper.isConnected);

/** Whether the paper of `node` is on its way out. That begins when all that travelled is there, and so its own words
 * are. That the paper is still on the page doesn't say so. @param {HTMLElement} node */
function hasLanded(node) {
  return onPaper(node) && Number(landings.get(node)?.fades?.effect?.getComputedTiming().progress) > 0;
}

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
  // A resize leaves out the block whose handle was pulled. Leave its landing alone too. For a sliding neighbour
  // without paper, compare the two visible positions before cancelling the run that puts it there.
  const nodes = blocksOf(canvas).filter((node) => {
    const from = was.get(idOf(node));
    if (!from) return false;
    if (pace === DRAG || !landings.has(node) || onPaper(node)) return true;
    const now = boxOf(contentOf(node));
    return now && Math.hypot(from.left - now.left, from.top - now.top) >= 1;
  });
  // One that has landed is let be: its paper goes on fading, once. One that is still on its way goes on from where it
  // was seen, to its place, and on its paper if it has that.
  const travels = nodes.filter((node) => !hasLanded(node));
  const lands = new Set(travels.filter(onPaper));
  travels.forEach(endLanding);
  const all = nodes.flatMap((node) => {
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
  // With nothing on its way, a card that was all but there is there now: its paper goes at once, and no other is made.
  const stand = all.every(({ still }) => still), moves = stand ? all.filter(({ node }) => lands.has(node)) : all;
  if (!moves.length) return;
  // What lies on paper does so until all have come to rest, or it would be read together with what glides by.
  const rest = stand ? 0 : Math.max(pace.land, pace.makeRoom), whole = rest + (pace.sheetGoes ?? DRAG.sheetGoes);
  /** Away till then, and back while the paper goes. @param {Keyframe} away @returns {Keyframe[]} */
  const after = (away) => [away, { ...away, offset: rest / whole }];
  for (const { node, content, box, to, x, y, still, carried, paper } of moves) {
    /** @type {Landing} */ const landing = landings.get(node) ?? { runs: [], papers: [] }, { runs, papers } = landing;
    landings.set(node, landing);
    /** @param {Element} part @param {Keyframe[]} keys @param {number | KeyframeAnimationOptions} how */
    const run = (part, keys, how) => {
      const one = part.animate(keys, how);
      runs.push(one);
      return one;
    };
    const how = { duration: carried ? pace.land : pace.makeRoom, easing: pace.ease };
    const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
    // A paper that is there already is one that fades. It goes along if the page has moved its words meanwhile.
    if (!still) for (const part of [content, ...papers]) run(part, fly, how);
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
      const goes = { duration: whole - rest, delay: rest, fill: /** @type {const} */ ('forwards') };
      const fades = landing.fades = run(sheet, [{ opacity: 1 }, { opacity: 0 }], goes);
      fades.onfinish = fades.oncancel = () => sheet.remove();
    }
    // The frame round the chosen one and its handles come when it has landed.
    run(node, after({ borderColor: 'transparent', outlineColor: 'transparent', boxShadow: 'none' }), whole);
    for (const part of node.querySelectorAll('[data-resize]')) run(part, after({ opacity: 0 }), whole);
  }
  // So does the line that lies over all blocks (chosen-frame.js). With nothing on its way it is let be.
  if (!stand && moves.some(({ carried }) => carried)) {
    for (const line of canvas.querySelectorAll('[data-slot="agility-chosen"]')) {
      line.animate(after({ opacity: 0 }), whole);
    }
  }
}
