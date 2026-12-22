// The space round a row of blocks that stand side by side in an article. Everything else there is one gap apart, less
// than the columns are from each other, so the row looked as if it belonged to the picture over it. It gets one gap
// more above and below: 32 px. Worked out from the places each time and never stored (decision 0013).
import { articleLook } from '../model/article.js';
import { sideBySide } from '../ops/side-by-side.js';

/** @typedef {import('../model/types.js').Section} Section */
export const ROW_AIR = 'var(--agility-gap-m)';

/**
 * Whether a block in `frame` gets that space above it and below it. A row is what the email and the terminal lay out
 * as columns (../ops/side-by-side.js). The space above goes on the blocks that open it and the space below on those
 * that end it. Between two rows it is given once, and never at the page's own edge.
 * Readers draw a quote with that space already (../canvas/page-css.js), so theirs and Check page's copy leave quotes
 * out. @param {Section | null} section @param {string} frame @param {boolean} [quotes] whether quotes get it too
 * @returns {(id: string) => readonly [boolean, boolean]}
 */
export function rowSpace(section, frame, quotes = false) {
  /** @type {Map<string, [boolean, boolean]>} */ const air = new Map();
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
        air.set(id, [above && area[0] === top, below && area[2] === bottom]);
      }
    }
  }
  return (id) => air.get(id) ?? [false, false];
}

/** The same as what a block's rule adds on a reader's page, '' for nothing.
 * @param {Section | null} section @param {string} frame @returns {(id: string) => string} */
export function rowAir(section, frame) {
  const space = rowSpace(section, frame);
  return (id) => {
    const [above, below] = space(id);
    return `${above ? `;margin-block-start:${ROW_AIR}` : ''}${below ? `;margin-block-end:${ROW_AIR}` : ''}`;
  };
}
