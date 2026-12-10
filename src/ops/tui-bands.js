// Terminal columns. In a wide terminal (100 columns and more) Web's side-by-side blocks (side-by-side.js, read from
// the panes' projected cell areas) are drawn as columns of panes with a fixed two-cell gutter, each column as wide as
// its share of the Web row and its words wrapped to that width. At 80 columns and below every pane keeps the full
// width, one under another. A band's columns end on one line: the last pane in a shorter column takes blank rows.
// The frame reads down each column, then on to the next, as Web reads the band. readBands reads such a frame back.
import { selectBorderCharset } from './tui-chrome.js';
import { CONTROLS, width } from './tui-cells.js';
import { columnWidths, sideBySide } from './side-by-side.js';

/** @typedef {{ id: string, area?: unknown }} Placed */
/** @typedef {{ rows: string[], heavy: boolean, cols: number, top: number, bottom: number }} Pane */

export const WIDE_COLS = 100;
export const GUTTER = '  ';
const LEAST = 30;
const LIGHT = { top: /^┌─+┐$/u, bottom: /^└─+┘$/u, side: '│' };
const HEAVY = { top: /^┏━+┓$/u, bottom: /^┗━+┛$/u, side: '┃' };

/** The bands drawn as columns at `cols`, with each column's width in cells.
 * @param {readonly Placed[]} panes @param {number} cols */
export function tuiBands(panes, cols) {
  if (cols < WIDE_COLS) return [];
  return sideBySide(panes).flatMap(({ columns, spans }) => {
    const widths = columnWidths(spans, cols, GUTTER.length, LEAST);
    return widths ? [{ columns, widths }] : [];
  });
}

/** The panes in groups to draw side by side: a band's columns, or one full-width pane.
 * @template {Placed} T @param {readonly T[]} panes @param {number} cols
 * @returns {{ columns: T[][], widths: number[] }[]} */
export function paneGroups(panes, cols) {
  const bands = new Map(tuiBands(panes, cols).map((band) => [band.columns[0][0], band]));
  const groups = [];
  for (let at = 0; at < panes.length;) {
    const band = bands.get(panes[at].id);
    const columns = band ? band.columns.map((ids) => ids.map(() => panes[at++])) : [[panes[at++]]];
    groups.push({ columns, widths: band?.widths ?? [cols] });
  }
  return groups;
}

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Draw one group's panes. `rows(pane, width)` gives a pane's rows for its width, inside the border and its space.
 * @template T @param {{ columns: T[][], widths: number[] }} group
 * @param {(pane: T, width: number) => string[]} rows @param {(pane: T) => boolean} focused @returns {string[]} */
export function drawGroup({ columns, widths }, rows, focused) {
  const drawn = columns.map((column, index) => column.map((pane) => ({ pane, rows: rows(pane, widths[index]) })));
  const height = Math.max(...drawn.map((column) => column.reduce((sum, { rows }) => sum + rows.length + 2, 0)));
  return drawn.map((column, index) => {
    const lines = [], cols = widths[index];
    column.forEach(({ pane, rows }, at) => {
      if (at === column.length - 1) while (lines.length + rows.length + 2 < height) rows.push('');
      const { topLeft, topRight, bottomLeft, bottomRight, horizontal, vertical } =
        selectBorderCharset({ focused: focused(pane) });
      lines.push(topLeft + horizontal.repeat(cols - 2) + topRight);
      for (const row of rows) {
        const room = cols - 4 - width(row);
        if (room < 0) throw new RangeError('a terminal pane row cannot fit at this width');
        lines.push(`${vertical} ${row}${' '.repeat(room)} ${vertical}`);
      }
      lines.push(bottomLeft + horizontal.repeat(cols - 2) + bottomRight);
    });
    return lines;
  }).reduce((joined, lines) => joined.map((line, at) => line + GUTTER + lines[at]));
}

/** Cut a line at cell offsets. Undefined when a glyph straddles a cut. @param {string} line @param {number[]} cuts */
function cut(line, cuts) {
  const parts = [''];
  let at = 0;
  for (const { segment } of GRAPHEMES.segment(line)) {
    if (cuts.includes(at)) parts.push('');
    const start = at;
    at += width(segment);
    if (cuts.some((edge) => edge > start && edge < at)) return undefined;
    parts[parts.length - 1] += segment;
  }
  return parts;
}

/** The slots a band's top line (line `top`) opens: pane tops with a gutter between each pair, from edge to edge.
 * @param {string} line @param {number} cols @param {number} top */
function tops(line, cols, top) {
  const slots = [];
  for (const { 0: edge, index } of line.matchAll(/[┌┏][─━]*[┐┓]/gu)) {
    const border = [LIGHT, HEAVY].find((shape) => shape.top.test(edge));
    const start = slots.length ? slots[slots.length - 1].end + GUTTER.length : 0;
    if (!border || index !== start) return undefined;
    const pane = { rows: [], heavy: border === HEAVY, cols: edge.length, top };
    slots.push({ start, end: index + edge.length, border, pane, done: [] });
  }
  return slots.at(-1)?.end === cols && line.length === cols ? slots : undefined;
}

/** Read a frame back into panes, in the order drawGroup lays them out. Undefined, after `add`, when a line breaks
 * the frame. @param {string} text @param {number} cols
 * @param {(code: string, path: string, message: string) => void} add @returns {Pane[] | undefined} */
export function readBands(text, cols, add) {
  /** @type {Pane[]} */ const panes = [];
  /** @type {any[] | undefined} */ let slots;
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    const path = `lines[${index}]`;
    const broken = () => add('pane-border', path, 'a pane line is missing its border');
    if (CONTROLS.test(line) || width(line) !== cols) return void add('line-width', path,
      'a pane line must occupy the requested cells and contain printable text');
    if (!slots) {
      slots = tops(line, cols, index);
      if (!slots) return void broken();
      continue;
    }
    const parts = cut(line, slots.flatMap(({ start, end }) => [start, end]).filter((at) => at > 0 && at < cols));
    if (!parts || parts.some((part, at) => at % 2 === 1 && part !== GUTTER)) return void broken();
    for (const [at, slot] of slots.entries()) {
      const part = parts[at * 2], { side, bottom } = slot.border;
      if (!slot.pane) {
        const border = [LIGHT, HEAVY].find(({ top }) => top.test(part));
        if (!border) return void broken();
        Object.assign(slot, { border, pane: { rows: [], heavy: border === HEAVY, cols: part.length, top: index } });
      } else if (bottom.test(part)) {
        slot.done.push({ ...slot.pane, bottom: index });
        slot.pane = undefined;
      } else if (part.startsWith(`${side} `) && part.endsWith(` ${side}`)) {
        slot.pane.rows.push(part.slice(2, -2).trimEnd());
      } else return void broken();
    }
    if (slots.every(({ pane }) => !pane)) {
      for (const { done } of slots) {
        // A band's blank rows close its shorter columns; a full-width pane has none.
        if (slots.length > 1) for (const pane of done) while (pane.rows.at(-1) === '') pane.rows.pop();
        panes.push(...done);
      }
      slots = undefined;
    }
  }
  if (slots) return void add('pane-border', 'lines', 'a pane is missing its closing border');
  return panes;
}
