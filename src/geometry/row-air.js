// The space round blocks that stand side by side in an article, worked out from the places each time and never stored
// (decision 0013). Everything else there is one gap apart, less than the columns are from each other, so a row looked
// as if it belonged to the picture over it: it gets one gap more above and below, 32 px in all. Where its columns
// stand one below the other instead, on a phone, each gets 48 px above it and so does what comes after the last, and
// a picture stands close to its own words, so nobody takes it for another text's: 8 px over its heading, and right
// under or over them where it is a column of its own. Numbers are read together, so they get a row's space round them
// all. All of it is space above a block: a reader's page has a rule of its own for the space below one.
import { articleLook } from '../model/article.js';
import { isMetric } from '../model/block-words.js';
import { belongs, sideBySide } from '../ops/side-by-side.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ id: string, area: number[] }} Placed */
const GAP = 'var(--agility-gap, var(--agility-gap-m))', SMALL = 'var(--agility-gap-s)';
/** What each kind of space adds to the page's own gap. */
export const ROW_AIR = 'var(--agility-gap-m)';
const COLUMN_AIR = `calc(6*${SMALL} - ${GAP})`, OWN_AIR = `calc(${SMALL} - ${GAP})`;
// A quote on a reader's page has a gap of its own above it and below it already (../canvas/page-css.js).
const QUOTE_AIR = `calc(6*${SMALL} - ${GAP} - var(--agility-gap-m))`;

/** @param {Section} section @param {Record<string, any>} places in the page's order @returns {Placed[]} */
const placedIn = (section, places) => section.blocks.flatMap((block) => {
  const area = Object.hasOwn(places, block?.id) ? places[block.id]?.area : undefined;
  return Array.isArray(area) && area.length === 4 ? [{ id: block.id, area }] : [];
});

/** @param {Map<string, any>} blocks @param {string} id */
const isPicture = (blocks, id) => /^(figure|image)$/.test(blocks.get(id).type);
/** @param {Map<string, any>} blocks @param {string} id */
const isQuote = (blocks, id) => blocks.get(id).type === 'quote';
/** Whether all that stands right above a block is quotes. @param {Placed[]} placed @param {Map<string, any>} blocks
 * @param {string} id */
function underQuotes(placed, blocks, id) {
  const top = placed.find((one) => one.id === id)?.area[0] ?? 0, over = placed.filter(({ area }) => area[2] <= top);
  const end = Math.max(...over.map(({ area }) => area[2])), near = over.filter(({ area }) => area[2] === end);
  return near.length > 0 && near.every((one) => isQuote(blocks, one.id));
}

/** What opens a row in the wide layout, and what comes first after it.
 * @param {string[][][]} rows @param {Placed[]} placed @param {Map<string, string>} air */
function beside(rows, placed, air) {
  for (const row of rows.map((columns) => new Set(columns.flat()))) {
    const inside = placed.filter(({ id }) => row.has(id)), others = placed.filter(({ id }) => !row.has(id));
    const top = Math.min(...inside.map(({ area }) => area[0])), end = Math.max(...inside.map(({ area }) => area[2]));
    const after = Math.min(...others.filter(({ area }) => area[0] >= end).map(({ area }) => area[0]));
    if (others.some(({ area }) => area[2] <= top)) {
      for (const { id, area } of inside) if (area[0] === top) air.set(id, ROW_AIR);
    }
    for (const { id, area } of others) if (area[0] === after) air.set(id, ROW_AIR);
  }
}

/** What opens each column where they stand one below the other, each whole and with nothing beside it, and what comes
 * after the last. Between numbers there is only the page's own gap.
 * @param {string[][][]} rows @param {Placed[]} placed @param {Map<string, string>} air
 * @param {Map<string, any>} blocks @param {boolean} editor which draws a box for a picture not chosen yet */
function below(rows, placed, air, blocks, editor) {
  const order = [...placed].sort((a, b) => a.area[0] - b.area[0]);
  for (const columns of rows) {
    const ids = columns.flat(), from = order.findIndex(({ id }) => ids.includes(id)), to = from + ids.length;
    if (ids.some((id, i) => order[from + i]?.id !== id)) continue;
    const first = Math.max(from, 1), near = order.slice(first, to + 1);
    if (near.some(({ area }, i) => area[0] < order[first + i - 1].area[2])) continue;
    const numbers = ids.every((id) => isMetric(blocks.get(id)));
    const joined = belongs(columns.map((column) => column.every((id) => isPicture(blocks, id))));
    const opens = new Set(columns.filter((_, c) => !joined[c]).map(([first]) => first));
    for (const [at, { id }] of near.entries()) {
      const i = first + at, over = blocks.get(order[i - 1].id);
      if (numbers) {
        if (i === to || (i === from && !air.has(id))) air.set(id, ROW_AIR);
      } else if (i === to || opens.has(id)) air.set(id, COLUMN_AIR);
      // A picture with words of its own under it keeps the page's gap. One not chosen yet is nothing to a reader.
      else if (isPicture(blocks, over.id) && (editor || over.src || over.binding) && !over.caption
        && blocks.get(id).type === 'heading') air.set(id, OWN_AIR);
    }
  }
}

/**
 * The space a block in `frame` gets above it, '' for none. A row is what the email and the terminal lay out as columns
 * (../ops/side-by-side.js).
 * @param {Section | null} section @param {string} frame @param {Record<string, any>} places the frame's own
 * @param {boolean} [quotes] whether a quote gets all of it, as in the editor, where it has no space of its own
 * @returns {(id: string) => string}
 */
export function rowSpace(section, frame, places, quotes = false) {
  /** @type {Map<string, string>} */ const air = new Map();
  if (section && articleLook(section)) {
    const rows = sideBySide(placedIn(section, section.layout.frames?.wide?.places ?? {})).map(({ columns }) => columns);
    const blocks = new Map(section.blocks.map((block) => [block?.id, block])), placed = placedIn(section, places);
    if (rows.length && frame === 'wide') beside(rows, placed, air);
    else if (rows.length) below(rows, placed, air, blocks, quotes);
    if (!quotes) for (const [id, space] of air) {
      const own = Number(isQuote(blocks, id)) + Number(underQuotes(placed, blocks, id));
      if (own) air.set(id, space === COLUMN_AIR && own === 1 ? QUOTE_AIR : '');
    }
  }
  return (id) => air.get(id) ?? '';
}

/** The same as what a block's rule adds on a reader's page.
 * @param {Section | null} section @param {string} frame @param {Record<string, any>} places */
export function rowAir(section, frame, places) {
  const space = rowSpace(section, frame, places);
  return (/** @type {string} */ id) => space(id) && `;margin-block-start:${space(id)}`;
}
