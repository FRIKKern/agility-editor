// The space round a row of blocks that stand side by side in an article. Everything else there is one gap apart, less
// than the columns are from each other, so the row looked as if it belonged to the picture over it. It gets one gap
// more above and below: 32 px. Worked out from the places each time and never stored (decision 0013).
import { articleLook } from '../model/article.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ id: string, area: number[] }} Box */

/** The boxes in runs whose rows overlap, from the top. @param {Box[]} boxes */
function runs(boxes) {
  /** @type {{ boxes: Box[], top: number, bottom: number }[]} */ const out = [];
  for (const box of [...boxes].sort((a, b) => a.area[0] - b.area[0])) {
    const [top, , bottom] = box.area, last = out.at(-1);
    if (last && top < last.bottom) {
      last.boxes.push(box);
      last.bottom = Math.max(last.bottom, bottom);
    } else out.push({ boxes: [box], top, bottom });
  }
  return out;
}

/** Whether some of the boxes stand clear of each other, side by side. @param {Box[]} boxes */
const beside = (boxes) => boxes.some(({ area: a }) => boxes.some(({ area: b }) => a[3] <= b[1]));

/**
 * What a block's own rule adds in `frame`, '' for nothing. The space above goes on the blocks that open the row and the
 * space below on those that end it. Between two rows it is given once, and never at the page's own edge.
 * Readers draw a quote with that space already (canvas/page-css.js), so theirs and Check page's copy leave quotes out.
 * @param {Section | null} section @param {string} frame @param {boolean} [quotes] whether quotes get it too
 * @returns {(id: string) => string}
 */
export function rowAir(section, frame, quotes = false) {
  /** @type {Map<string, string>} */ const air = new Map();
  if (frame === 'wide' && section && articleLook(section)) {
    const has = new Set(quotes ? [] : section.blocks.filter((block) => block?.type === 'quote').map(({ id }) => id));
    const all = runs(Object.entries(section.layout.frames?.wide?.places ?? {}).flatMap(([id, place]) =>
      Array.isArray(place?.area) && place.area.length === 4 ? [{ id, area: place.area }] : []));
    all.forEach(({ boxes, top, bottom }, i) => {
      if (!beside(boxes)) return;
      const above = i > 0 && !beside(all[i - 1].boxes), below = i < all.length - 1;
      for (const { id, area } of boxes) {
        if (has.has(id)) continue;
        air.set(id, (above && area[0] === top ? ';margin-block-start:var(--agility-gap-m)' : '')
          + (below && area[2] === bottom ? ';margin-block-end:var(--agility-gap-m)' : ''));
      }
    });
  }
  return (id) => air.get(id) ?? '';
}
