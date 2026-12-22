// The space round blocks that stand side by side in an article, worked out from the places each time and never stored
// (decision 0013). Everything else there is one gap apart, less than the columns are from each other, so a row looked
// as if it belonged to the picture over it: it gets one gap more above and below, 32 px in all. Where its columns
// stand one below the other instead, on a phone, each gets 48 px above it and so does what comes after the last, and
// a picture stands close to its own words, so nobody takes it for another text's: 8 px over its heading, and right
// under or over them where it is a column of its own. Numbers are read together, so they get a row's space round them
// all. All of it is space above a block: a reader's page has a rule of its own for the space below one.
import { belongs, sideBySide } from '../ops/side-by-side.js';
import { downwards, ownAt, placedBlocks } from './placed-blocks.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./placed-blocks.js').Placed} Placed */
/** What each block gets above it, by id, with no prototype. @typedef {Record<string, string>} Air */
/** A row's columns, and its ids as keys.
 * @typedef {{ columns: string[][], ids: Record<string, true>, count: number }} Row */
const GAP = 'var(--agility-gap, var(--agility-gap-m))', SMALL = 'var(--agility-gap-s)';
/** What each kind of space adds to the page's own gap. */
export const ROW_AIR = 'var(--agility-gap-m)';
const COLUMN_AIR = `calc(6*${SMALL} - ${GAP})`, OWN_AIR = `calc(${SMALL} - ${GAP})`;
// A quote on a reader's page has a gap of its own above it and below it already (../canvas/page-css.js).
const QUOTE_AIR = `calc(6*${SMALL} - ${GAP} - var(--agility-gap-m))`;

/** The rows of the wide layout. @param {unknown} section @returns {Row[]} */
function rowsOf(section) {
  const bands = sideBySide(placedBlocks(section, ownAt(section, 'layout', 'frames', 'wide', 'places')));
  /** @type {Row[]} */ const out = [];
  for (let b = 0; b < bands.length; b++) {
    const { columns } = bands[b], ids = Object.create(null);
    let count = 0;
    for (let c = 0; c < columns.length; c++) {
      for (let r = 0; r < columns[c].length; r++, count++) ids[columns[c][r]] = true;
    }
    out[b] = { columns, ids, count };
  }
  return out;
}

/** Whether all that stands right above a block is quotes. @param {Placed[]} placed @param {Placed} block */
function underQuotes(placed, { area: [top] }) {
  let end = 0, quotes = false;
  for (let i = 0; i < placed.length; i++) {
    const { area, type } = placed[i];
    if (area[2] > top || area[2] < end) continue;
    quotes = type === 'quote' && (quotes || area[2] > end);
    end = area[2];
  }
  return quotes;
}

/** What opens a row in the wide layout, and what comes first after it. @param {Row} row @param {Placed[]} placed
 * @param {Air} air */
function beside({ ids }, placed, air) {
  let top = Infinity, end = 0, over = false, after = Infinity;
  for (let i = 0; i < placed.length; i++) {
    const { id, area } = placed[i];
    if (ids[id] && area[0] < top) top = area[0];
    if (ids[id] && area[2] > end) end = area[2];
  }
  for (let i = 0; i < placed.length; i++) {
    const { id, area } = placed[i];
    if (ids[id]) continue;
    if (area[2] <= top) over = true;
    if (area[0] >= end && area[0] < after) after = area[0];
  }
  for (let i = 0; i < placed.length; i++) {
    const { id, area } = placed[i];
    if (ids[id] ? over && area[0] === top : area[0] === after) air[id] = ROW_AIR;
  }
}

/** What opens each column where they stand one below the other, each whole and with nothing beside it, and what comes
 * after the last. Between numbers there is only the page's own gap.
 * @param {Row} row @param {Placed[]} order from the top down @param {Air} air
 * @param {boolean} editor which draws a box for a picture not chosen yet */
function below({ columns, ids, count }, order, air, editor) {
  let from = 0, numbers = true;
  while (from < order.length && !ids[order[from].id]) from++;
  const to = from + count;
  /** @type {boolean[]} */ const pictures = [];
  for (let c = 0, i = from; c < columns.length; c++) {
    pictures[c] = true;
    for (let r = 0; r < columns[c].length; r++, i++) {
      if (i >= order.length || order[i].id !== columns[c][r]) return;
      if (!order[i].picture) pictures[c] = false;
      if (!order[i].number) numbers = false;
    }
  }
  for (let i = from || 1; i <= to && i < order.length; i++) if (order[i].area[0] < order[i - 1].area[2]) return;
  const joined = belongs(pictures);
  for (let c = 0, i = from; c < columns.length; c++) for (let r = 0; r < columns[c].length; r++, i++) {
    if (!i) continue;
    const { id, type } = order[i], over = order[i - 1];
    if (numbers) {
      if (i === from) air[id] ??= ROW_AIR;
    } else if (r === 0 && !joined[c]) air[id] = COLUMN_AIR;
    // A picture with words of its own under it keeps the page's gap. One not chosen yet is nothing to a reader.
    else if (over.picture && (editor || over.source) && !over.caption && type === 'heading') air[id] = OWN_AIR;
  }
  if (to < order.length) air[order[to].id] = numbers ? ROW_AIR : COLUMN_AIR;
}

/**
 * The space a block in `frame` gets above it, '' for none. A row is what the email and the terminal lay out as columns
 * (../ops/side-by-side.js).
 * @param {Section | null} section @param {string} frame @param {Record<string, any>} places the frame's own
 * @param {boolean} [quotes] whether a quote gets all of it, as in the editor, where it has no space of its own
 * @returns {(id: string) => string}
 */
export function rowSpace(section, frame, places, quotes = false) {
  /** @type {Air} */ const air = Object.create(null);
  const rows = ownAt(section, 'layout', 'article') === true ? rowsOf(section) : [];
  const placed = rows.length ? placedBlocks(section, places) : [], order = downwards(placed);
  for (let r = 0; r < rows.length; r++) {
    if (frame === 'wide') beside(rows[r], placed, air);
    else below(rows[r], order, air, quotes);
  }
  for (let i = 0; !quotes && i < placed.length; i++) {
    const { id, type } = placed[i];
    if (!air[id]) continue;
    const own = Number(type === 'quote') + Number(underQuotes(placed, placed[i]));
    if (own) air[id] = air[id] === COLUMN_AIR && own === 1 ? QUOTE_AIR : '';
  }
  return (id) => air[id] ?? '';
}

/** The same as what a block's rule adds on a reader's page.
 * @param {Section | null} section @param {string} frame @param {Record<string, any>} places */
export function rowAir(section, frame, places) {
  const space = rowSpace(section, frame, places);
  return (/** @type {string} */ id) => space(id) && `;margin-block-start:${space(id)}`;
}
