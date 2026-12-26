// From where the blocks were seen to where they are now: the ones that were let go land, and the others slide.
import { blocksOf, boxOf, contentOf, idOf, sheetFor } from './card.js';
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

/** All are read before any is moved, so the page is laid out once.
 * @param {HTMLElement} canvas @param {Map<string, Edges>} was @param {Set<string>} held the ones that land
 * @param {{ land: number, makeRoom: number, sheetGoes: number, ease: string }} [pace]
 * @param {{ past?: Set<string>, open?: Map<string, Edges> }} [room] `past`: on their way past what is in the hand, and
 * over it. `open`: the places that stand open (soft-room.js) */
export function slide(canvas, was, held, pace = MOTION, { past, open } = {}) {
  const { innerHeight = 0 } = canvas.ownerDocument.defaultView ?? {};
  if (isCalm(canvas.ownerDocument)) return;
  const moves = blocksOf(canvas).flatMap((node) => {
    const id = idOf(node), from = was.get(id), content = contentOf(node), to = boxOf(content);
    const box = boxOf(node);
    if (!from || !to || !box || !content.animate) return [];
    const x = from.left - to.left, y = from.top - to.top;
    const near = [from, to].some(({ top, bottom }) => bottom > 0 && top < innerHeight);
    return near && Math.hypot(x, y) >= 1 ? [{ id, node, content, box, to, x, y }] : [];
  });
  // What lies on paper does so until all have come to rest, or it would be read together with what glides by.
  const rest = Math.max(pace.land, pace.makeRoom), whole = rest + pace.sheetGoes;
  /** Away till then, and back while the paper goes. @param {Keyframe} away @returns {Keyframe[]} */
  const after = (away) => [away, { ...away, offset: rest / whole }];
  for (const { id, node, content, box, to, x, y } of moves) {
    const carried = held.has(id), over = carried || past?.has(id);
    const how = { duration: carried ? pace.land : pace.makeRoom, easing: pace.ease };
    const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
    content.animate(fly, how);
    // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
    const clear = { backgroundColor: 'transparent' };
    node.animate([clear, clear], how);
    if (!over) continue;
    const high = { zIndex: carried ? CARRIED : PAST };
    node.animate([high, high], whole);
    const sheet = sheetFor(content, to, box, node, carried);
    sheet.style.zIndex = '-1';
    node.append(sheet);
    sheet.animate(fly, how);
    const goes = { duration: pace.sheetGoes, delay: rest, fill: /** @type {const} */ ('forwards') };
    sheet.animate([{ opacity: 1 }, { opacity: 0 }], goes).onfinish = () => sheet.remove();
    // The frame round the chosen one and its handles come when it has landed.
    node.animate(after({ borderColor: 'transparent', outlineColor: 'transparent', boxShadow: 'none' }), whole);
    for (const part of node.querySelectorAll('[data-resize]')) part.animate(after({ opacity: 0 }), whole);
    const stood = carried && open?.get(id);
    if (!stood || Math.hypot(stood.left - to.left, stood.top - to.top) >= 2) continue;
    // Its place stays open until it is in it.
    const { place, left, top } = openPlace(canvas.ownerDocument, box, to);
    Object.assign(place.style, { zIndex: '-1', left: `${left - node.clientLeft}px`, top: `${top - node.clientTop}px` });
    sheet.before(place);
    place.animate([{ opacity: 1 }, { opacity: 0 }], { ...how, fill: 'forwards' }).onfinish = () => place.remove();
  }
  // So does the line that lies over all blocks (chosen-frame.js).
  if (moves.some(({ id }) => held.has(id))) {
    for (const line of canvas.querySelectorAll('[data-slot="agility-chosen"]')) {
      line.animate(after({ opacity: 0 }), whole);
    }
  }
}
