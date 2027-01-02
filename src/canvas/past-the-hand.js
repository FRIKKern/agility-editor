// The others glide while a block is carried, each from as far as it has come, so a hand that turns turns them too. The
// ones it is carried past have to come over to its other side. Under it their words would be gone on the way, so there
// a picture of each goes over it, on paper of its own, and can be read all the way.
import { emptyLike, picture } from './card.js';
import { endLanding } from './glide.js';
import { DRAG } from './motion.js';

/** @typedef {{ x: number, y: number }} Way */

/** @param {HTMLElement} canvas @param {HTMLElement} above right over what is in the hand
 * @param {Map<string, import('./standing.js').Stood>} stood */
export function gliding(canvas, above, stood) {
  /** How far each has gone. @type {Map<string, Way>} */ const moved = new Map();
  /** @type {Map<string, Set<Animation>>} */ const running = new Map();
  /** @type {Map<string, HTMLElement>} */ const past = new Map();
  /** @type {HTMLElement | undefined} */ let layer;

  /** The block itself isn't seen till it is there. It keeps the focus, so a text that is open in it stays open.
   * @param {string} id */
  function raise(id) {
    const { node, box } = /** @type {import('./standing.js').Stood} */ (stood.get(id));
    if (past.has(id)) return;
    endLanding(node);
    if (!layer) {
      layer = emptyLike(canvas);
      layer.dataset.past = '';
      layer.style.zIndex = '2147483647';
      above.after(layer);
    }
    const from = canvas.getBoundingClientRect(), base = layer.getBoundingClientRect();
    const { place } = picture(layer, node, false);
    Object.assign(place.style, { left: `${box.left + from.left - base.left}px`,
      top: `${box.top + from.top - base.top}px` });
    node.style.opacity = '0';
    past.set(id, place);
  }
  /** @param {string} id */
  function lower(id) {
    if (!past.has(id)) return;
    past.get(id)?.remove();
    past.delete(id);
    Object.assign(stood.get(id)?.node.style ?? {}, { opacity: '' });
  }

  /** All stand still, at home. */
  function still() {
    for (const mine of running.values()) for (const one of mine) one.cancel();
    running.clear();
    for (const id of [...past.keys()]) lower(id);
    for (const { node } of stood.values()) node.style.transform = '';
    moved.clear();
  }

  return {
    moved, past, still,
    /** Puts `id` as far from home as `to`. @param {string} id @param {Way} to @param {Set<string>} [passed] it glides
     * there, and these go past the hand. Without it, it goes with the hand, at once */
    go(id, to, passed) {
      const node = stood.get(id)?.node, was = moved.get(id) ?? { x: 0, y: 0 }, x = was.x - to.x, y = was.y - to.y;
      if (!node || (!x && !y)) return;
      moved.set(id, to);
      const glides = passed && typeof node.animate === 'function' && Math.hypot(x, y) >= 1;
      if (glides && passed.has(id)) raise(id);
      const twin = past.get(id), on = twin ? [node, twin] : [node];
      for (const each of on) each.style.transform = to.x || to.y ? `translate(${to.x}px, ${to.y}px)` : '';
      if (!glides) return;
      const mine = running.get(id) ?? new Set();
      running.set(id, mine);
      const [one] = on.map((each) => each.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }],
        { duration: DRAG.makeRoom, easing: DRAG.ease, composite: 'add' }));
      mine.add(one);
      one.onfinish = () => {
        mine.delete(one);
        if (!mine.size) lower(id);
      };
    },
    end() {
      still();
      layer?.remove();
    },
  };
}
