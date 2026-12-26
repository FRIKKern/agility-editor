// Where the blocks of a page stand with nothing carried, in numbers, and again if the page gets another size by itself:
// a picture that comes, or a window made smaller.
import { contentOf, idOf } from './card.js';
import { flown } from './glide.js';
import { canvasBlocks } from './roving.js';

/** @typedef {import('./card.js').Edges} Edges */
/** How a block stands, from the corner of the canvas: its box, and what is seen of it.
 * @typedef {{ node: HTMLElement, box: Edges, at: Edges }} Stood */

/** @param {HTMLElement} canvas @param {() => void} before called before all are read again
 * @param {() => void} changed called after */
export function standing(canvas, before, changed) {
  const win = canvas.ownerDocument.defaultView, scrolled = () => win?.scrollY ?? 0;
  /** @type {Map<string, Stood>} */ const stood = new Map();
  /** @type {import('./article-flow.js').Rest} */ const rest = new Map();
  let from = canvas.getBoundingClientRect(), page = 0;

  function read() {
    from = canvas.getBoundingClientRect();
    page = from.top + scrolled();
    const on = (/** @type {Edges} */ { left, right, top, bottom }) =>
      ({ left: left - from.left, right: right - from.left, top: top - from.top, bottom: bottom - from.top });
    for (const node of canvasBlocks(canvas)) {
      // One that still lands from the last drop glides on, and stands where it is going.
      const { x, y } = flown(node), seen = (contentOf(node) ?? node).getBoundingClientRect();
      const box = on(node.getBoundingClientRect()), at = on({ left: seen.left - x, right: seen.right - x,
        top: seen.top - y, bottom: seen.bottom - y });
      stood.set(idOf(node), { node, box, at });
      rest.set(node, { top: box.top, height: box.bottom - box.top });
    }
  }
  read();

  const Observer = win?.ResizeObserver, watch = Observer && new Observer(() => {
    const { width, height } = canvas.getBoundingClientRect();
    if (Math.abs(width - from.width) < 1 && Math.abs(height - from.height) < 1) return;
    before();
    read();
    changed();
  });
  watch?.observe(canvas);

  return {
    stood, rest,
    /** The upper and lower edge of what is seen of `ids`. @param {string[]} ids */
    around(ids) {
      const all = ids.flatMap((id) => stood.get(id)?.at ?? []);
      return { top: Math.min(...all.map(({ top }) => top)), bottom: Math.max(...all.map(({ bottom }) => bottom)) };
    },
    /** Whether a block that has gone `y` px down can be seen, or soon. @param {string} id @param {number} y */
    near(id, y) {
      const { top = 0, bottom = 0 } = stood.get(id)?.box ?? {}, high = win?.innerHeight ?? 0, seen = scrolled() - page;
      return bottom + y > seen - high && top + y < seen + 2 * high;
    },
    /** Where they are seen in the window, each `way` from home. @param {string[]} ids
     * @param {(id: string) => { x: number, y: number }} way @returns {Map<string, Edges>} */
    seen(ids, way) {
      const { left, top } = canvas.getBoundingClientRect();
      return new Map(ids.flatMap((id) => {
        const at = stood.get(id)?.at, { x, y } = way(id);
        return at ? [[id, { left: at.left + left + x, right: at.right + left + x, top: at.top + top + y,
          bottom: at.bottom + top + y }]] : [];
      }));
    },
    end() { watch?.disconnect(); },
  };
}
