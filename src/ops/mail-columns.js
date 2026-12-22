// Side-by-side Web blocks as email columns. A band (side-by-side.js) becomes one row of the mail stack holding a
// column per Web column: an inline-block div, fluid up to its share of the band, around its own stack of block rows.
// It starts where the text above it starts and is as wide as the text's room in a 600 px body, its columns side by
// side. Where a screen is narrower (mobile, 375 px) they wrap and stack in reading order, with no media query. A
// gutter is padding inside the column before it, so a stacked column never overflows. Classic Outlook ignores the
// divs, so a fixed-width ghost table in conditional comments holds the same columns there, top-aligned.
import { isMetric } from '../model/block-words.js';
import { columnWidths, LEAST_PX, NUMBERS_PX } from './side-by-side.js';
import { webColumns, webPlacementLoss } from './web-placement-loss.js';
import {
  BAND_CLOSE, bandOpen, COLUMN_AIR, columnClose, columnOpen, GUTTER_PX, MAIL_BAND_PX, NUMBERS_AIR,
} from './mail-columns-markup.js';
import { bandOf, budget, listed, listOf, put } from './mail-columns-read.js';
import { METRIC_CELL } from './mail-metric.js';

/** @typedef {import('./mail-columns-read.js').Budget} Budget */
/** @typedef {{ nodes: readonly { id: string, type?: string, sourceType?: string, content?: unknown }[] }} Chunk */
const SavedTypeError = TypeError;
const apply = Reflect.apply, includes = String.prototype.includes;
/** Columns beside each other, or one below the other when it has no widths.
 * @typedef {{ columns: string[][], widths: number[] }} MailBand */
/** Whether a rendered row is a number over its label. @param {string} row */
export const isNumber = (row) => apply(includes, row, [METRIC_CELL]);

/** The bands the email lays out as columns: Web's side-by-side bands whose blocks keep their order in the mail stack
 * and share no keep-together group with a block outside. Each column keeps at least 200 px, as on Web, or 120 where all
 * are numbers (column-limit.js). Where one can't, they stand one below the other, and the band has no widths.
 * @param {unknown} section @param {readonly Chunk[]} chunks @returns {MailBand[]} */
export function mailBands(section, chunks) {
  const sent = chunks.flatMap(({ nodes }) => nodes), order = sent.map(({ id }) => id);
  return webColumns(section).bands.flatMap(({ columns, spans }) => {
    const ids = columns.flat(), start = order.indexOf(ids[0]);
    const split = chunks.some(({ nodes }) => nodes.some(({ id }) => ids.includes(id)) &&
      !nodes.every(({ id }) => ids.includes(id)));
    if (start < 0 || split || ids.some((id, i) => order[start + i] !== id)) return [];
    const numbers = sent.slice(start, start + ids.length).every(({ content, sourceType, type }) =>
      isMetric({ .../** @type {object} */ (content), type: sourceType ?? type }));
    const widths = columnWidths(spans, MAIL_BAND_PX, GUTTER_PX, numbers ? NUMBERS_PX : LEAST_PX);
    return widths || !numbers ? [{ columns, widths: widths ?? [] }] : [];
  });
}

/** The email's layout of a Web section's mail chunks: its column bands, the most columns in one, and the placement
 * the email cannot hold (web-placement-loss.js). @param {unknown} section
 * @param {readonly Chunk[]} chunks */
export function mailLayout(section, chunks) {
  const bands = mailBands(section, chunks);
  const beside = bands.flatMap(({ columns, widths }) => widths.length ? [columns] : []);
  const loss = webPlacementLoss(section, new Set(beside.flat(2)));
  return { bands, columns: Math.max(1, ...beside.map((columns) => columns.length)), losses: loss ? [loss] : [] };
}

// columnStacks and joinColumnRows read their caller's ids, rows and bands once per call as own data
// (mail-columns-read.js), by indexed loops: no Array member is looked up live, so a replaced one decides nothing.
/** The bands whose blocks run in order in `ids`, each with the index of its first block; a band that is not data
 * is left out. @param {Budget} b @param {readonly unknown[]} ids @param {unknown} bands */
function placed(b, ids, bands) {
  /** @type {(MailBand & { at: number })[]} */ const out = [];
  const list = bands === undefined ? [] : listOf(b, bands) ?? [];
  for (let i = 0; i < list.length; i += 1) {
    const band = bandOf(b, list[i]);
    if (!band) continue;
    let at = -1;
    for (let k = 0; at < 0 && k < ids.length; k += 1) if (ids[k] === band.columns[0][0]) at = k;
    let next = at, fits = at >= 0;
    for (let c = 0; fits && c < band.columns.length; c += 1) {
      const column = band.columns[c];
      for (let r = 0; fits && r < column.length; r += 1) fits = next < ids.length && ids[next++] === column[r];
    }
    if (fits) put(out, out.length, { columns: band.columns, widths: band.widths, at });
  }
  return out;
}

/** Each row's stack: `band/column` for a row in a column, `below/band/column` where the columns stand one below the
 * other, '' outside any band. A callout gap spaces two callouts only within one stack, so a column's first row stays
 * level with its neighbours' (mail-render.js).
 * @param {unknown} ids @param {unknown} [bands] the transform's MailBand list */
export function columnStacks(ids, bands) {
  const b = budget(), list = listed(b, ids, 'the block ids');
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < list.length; i += 1) put(out, i, '');
  const found = placed(b, list, bands);
  for (let band = 0; band < found.length; band += 1) {
    const { columns, widths } = found[band], stack = widths.length ? `${band}/` : `below/${band}/`;
    let at = found[band].at;
    for (let c = 0; c < columns.length; c += 1) {
      for (let r = 0; r < columns[c].length; r += 1) put(out, at++, stack + c);
    }
  }
  return out;
}

/** Join rendered block rows, wrapping each band's rows in its column markup.
 * @param {unknown} ids @param {unknown} rows @param {unknown} [bands] the transform's MailBand list */
export function joinColumnRows(ids, rows, bands) {
  const b = budget(), list = listed(b, ids, 'the block ids'), out = listed(b, rows, 'the rows');
  // A row per id, so a band placed by the ids never reaches past the rows to an inherited index.
  if (out.length !== list.length) throw new SavedTypeError('expected a row for each block id');
  for (let i = 0; i < out.length; i += 1) {
    if (typeof out[i] !== 'string') throw new SavedTypeError('expected each row as a string');
  }
  const found = placed(b, list, bands);
  for (let f = 0; f < found.length; f += 1) {
    const { columns, widths } = found[f];
    let at = found[f].at, air = NUMBERS_AIR;
    if (!widths.length) continue;
    for (let c = 0, i = at; c < columns.length; c += 1) {
      for (let r = 0; r < columns[c].length; r += 1) if (!isNumber(/** @type {string} */ (out[i++]))) air = COLUMN_AIR;
    }
    for (let index = 0; index < columns.length; index += 1) {
      const last = index === columns.length - 1, width = widths[index];
      put(out, at, (index ? '' : bandOpen(columns.length)) +
        columnOpen(width, width + (last ? 0 : GUTTER_PX), last, air) + out[at]);
      at += columns[index].length;
      put(out, at - 1, out[at - 1] + columnClose(last) + (last ? BAND_CLOSE : ''));
    }
  }
  let html = '';
  for (let i = 0; i < out.length; i += 1) html += out[i];
  return html;
}
