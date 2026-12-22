// The space round a row of blocks that stand side by side in an article. Everything else there is one gap apart, less
// than the columns are from each other, so the row looked as if it belonged to the picture over it. It gets one gap
// more above and below: 32 px. Worked out from the places each time and never stored (decision 0013).
import { articleLook } from '../model/article.js';
import { sideBySide } from '../ops/side-by-side.js';

/** @typedef {import('../model/types.js').Section} Section */

/**
 * What a block's own rule adds in `frame`, '' for nothing. A row is what the email and the terminal lay out as columns
 * (../ops/side-by-side.js). The space above goes on the blocks that open it and the space below on those that end it.
 * Between two rows it is given once, and never at the page's own edge.
 * Readers draw a quote with that space already (../canvas/page-css.js), so theirs and Check page's copy leave quotes
 * out. @param {Section | null} section @param {string} frame @param {boolean} [quotes] whether quotes get it too
 * @returns {(id: string) => string}
 */
export function rowAir(section, frame, quotes = false) {
  /** @type {Map<string, string>} */ const air = new Map();
  if (frame === 'wide' && section && articleLook(section)) {
    const places = section.layout.frames?.wide?.places ?? {};
    const areas = new Map(Object.entries(places).flatMap(([id, place]) =>
      Array.isArray(place?.area) && place.area.length === 4 ? [[id, place.area]] : []));
    const rows = sideBySide(section.blocks.map((block) => ({ id: block?.id, area: areas.get(block?.id) })))
      .map(({ columns }) => new Set(columns.flat()));
    const own = new Set(quotes ? [] : section.blocks.filter((block) => block?.type === 'quote').map(({ id }) => id));
    for (const row of rows) {
      const inside = [...row].map((id) => /** @type {number[]} */ (areas.get(id)));
      const top = Math.min(...inside.map((area) => area[0])), bottom = Math.max(...inside.map((area) => area[2]));
      const others = [...areas].filter(([id]) => !row.has(id));
      const over = others.filter(([, area]) => area[2] <= top).sort((a, b) => b[1][2] - a[1][2])[0];
      const above = over && !rows.some((other) => other.has(over[0]));
      const below = others.some(([, area]) => area[0] >= bottom);
      for (const id of row) {
        const area = /** @type {number[]} */ (areas.get(id));
        if (own.has(id)) continue;
        air.set(id, (above && area[0] === top ? ';margin-block-start:var(--agility-gap-m)' : '')
          + (below && area[2] === bottom ? ';margin-block-end:var(--agility-gap-m)' : ''));
      }
    }
  }
  return (id) => air.get(id) ?? '';
}
