// Side-by-side Web blocks as email columns. A band (side-by-side.js) becomes one row of the mail stack holding a
// column per Web column: an inline-block div, fluid up to its share of the band, around its own stack of block rows.
// The band is the 600 px body less a 24 px inset each side, centred, as a mail app's reading pane insets a message
// (the preview's 16 px margin leaves 568 px), so its columns stay side by side on a desktop; where a screen is
// narrower (mobile, 375 px) they wrap and stack in reading order, at the left, with no media query. A gutter is padding
// inside the column before it, so a stacked column never overflows. Classic Outlook ignores the divs, so a fixed-width
// ghost table in conditional comments holds the same columns there (as mail-vml.js does for its boxes), top-aligned.
import { columnWidths } from './side-by-side.js';
import { webColumns, webPlacementLoss } from './web-placement-loss.js';

/** @typedef {{ columns: string[][], widths: number[] }} MailBand */

export const MAIL_BAND_PX = 552;
export const GUTTER_PX = 24;
const LEAST_PX = 120;
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const mso = (/** @type {string} */ html) => `<!--[if mso]>${html}<![endif]-->`;

const BAND_STYLE = `max-width: ${MAIL_BAND_PX}px; margin: 0 auto;`;
// Outlook's ghost table, written and read back (`§` is a column's width).
const GHOST_BAND = mso(`<table ${TABLE} width="${MAIL_BAND_PX}" align="center"><tr>`);
const ghostColumn = (/** @type {number | string} */ width) => mso(`<td width="${width}" valign="top">`);
const ghostNext = (/** @type {boolean} */ last) => mso(`</td>${last ? '' : `<td width="${GUTTER_PX}"></td>`}`);
const GHOST_CLOSE = mso('</tr></table>');

/** @param {number | string} count */
const bandOpen = (count) => `<tr><td data-columns="${count}"><div style="${BAND_STYLE}">${GHOST_BAND}`;
/** @param {number | string} width @param {number | string} cap the width and its gutter @param {boolean} last */
const columnOpen = (width, cap, last) => ghostColumn(width) +
  `<div style="display: inline-block; width: 100%; max-width: ${cap}px; vertical-align: top;` +
  `${last ? '' : ` box-sizing: border-box; padding-right: ${GUTTER_PX}px;`}"><table ${TABLE} width="100%"><tbody>`;
/** @param {boolean} last */
const columnClose = (last) => `</tbody></table></div>${ghostNext(last)}`;
const BAND_CLOSE = `${GHOST_CLOSE}</div></td></tr>`;

/** The bands the email lays out as columns: Web's side-by-side bands whose blocks keep their order in the mail stack
 * and share no keep-together group with a block outside, while each column keeps at least 120 px.
 * @param {unknown} section @param {readonly { nodes: readonly { id: string }[] }[]} chunks @returns {MailBand[]} */
export function mailBands(section, chunks) {
  const order = chunks.flatMap(({ nodes }) => nodes.map(({ id }) => id));
  return webColumns(section).bands.flatMap(({ columns, spans }) => {
    const ids = columns.flat(), start = order.indexOf(ids[0]);
    const split = chunks.some(({ nodes }) => nodes.some(({ id }) => ids.includes(id)) &&
      !nodes.every(({ id }) => ids.includes(id)));
    const widths = columnWidths(spans, MAIL_BAND_PX, GUTTER_PX, LEAST_PX);
    return start < 0 || split || !widths || ids.some((id, i) => order[start + i] !== id) ? [] : [{ columns, widths }];
  });
}

/** The email's layout of a Web section's mail chunks: its column bands, the most columns in one, and the placement
 * the email cannot hold (web-placement-loss.js). @param {unknown} section
 * @param {readonly { nodes: readonly { id: string }[] }[]} chunks */
export function mailLayout(section, chunks) {
  const bands = mailBands(section, chunks);
  const loss = webPlacementLoss(section, new Set(bands.flatMap(({ columns }) => columns.flat())));
  return { bands, columns: Math.max(1, ...bands.map(({ columns }) => columns.length)), losses: loss ? [loss] : [] };
}

/** The bands whose blocks run in order in `ids`, each with the index of its first block.
 * @param {readonly string[]} ids @param {readonly MailBand[]} bands */
const placed = (ids, bands) => bands.flatMap((band) => {
  const at = ids.indexOf(band.columns[0]?.[0]);
  return at < 0 || band.columns.flat().some((id, i) => ids[at + i] !== id) ? [] : [{ ...band, at }];
});

/** Each row's stack: `band/column` for a row in a column, '' outside any band. A callout gap spaces two callouts
 * only within one stack, so a column's first row stays level with its neighbours' (mail-render.js).
 * @param {readonly string[]} ids @param {readonly MailBand[]} [bands] */
export function columnStacks(ids, bands = []) {
  const out = ids.map(() => '');
  placed(ids, bands).forEach(({ columns, at: first }, band) => {
    let at = first;
    columns.forEach((column, index) => column.forEach(() => { out[at++] = `${band}/${index}`; }));
  });
  return out;
}

/** Join rendered block rows, wrapping each band's rows in its column markup.
 * @param {readonly string[]} ids @param {readonly string[]} rows @param {readonly MailBand[]} [bands] */
export function joinColumnRows(ids, rows, bands = []) {
  const out = [...rows];
  for (const { columns, widths, at: first } of placed(ids, bands)) {
    let at = first;
    columns.forEach((column, index) => {
      const last = index === columns.length - 1;
      const width = widths[index];
      out[at] = (index ? '' : bandOpen(columns.length)) + columnOpen(width, width + (last ? 0 : GUTTER_PX), last) +
        out[at];
      at += column.length;
      out[at - 1] += columnClose(last) + (last ? BAND_CLOSE : '');
    });
  }
  return out.join('');
}

const WIDTH = '([1-9]\\d{0,2})';
const source = (/** @type {string} */ html, /** @type {string[]} */ groups) =>
  html.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/§/g, () => groups.shift() ?? '');
const pattern = (/** @type {string} */ html, /** @type {string[]} */ groups) => new RegExp(source(html, groups), 'y');
const OPEN = pattern(bandOpen('§'), ['([2-9])']);
const COLUMN = [false, true].map((last) => pattern(columnOpen('§', '§', last), [WIDTH, WIDTH]));
const NEXT = [false, true].map((last) => pattern(columnClose(last), []));
const CLOSE = pattern(BAND_CLOSE, []);

/** @typedef {{ count: number, index: number, rows: number, sum: number }} ColumnState */
/** @returns {ColumnState} */
export const columnState = () => ({ count: 0, index: 0, rows: -1, sum: 0 });

/** Read the column markup at `at` for the mail validator (mail-markup.js). Returns the offset after it, or -1 when
 * it is out of place: a band of two to nine columns, none empty or under 120 px, whose widths and gutters fill the
 * band.
 * Block rows inside a column are the validator's own; it counts them in `state.rows`.
 * @param {string} html @param {number} at @param {ColumnState} state */
export function readColumns(html, at, state) {
  const read = (/** @type {RegExp} */ re) => {
    re.lastIndex = at;
    return re.exec(html);
  };
  for (;;) {
    const last = state.index === state.count - 1;
    let found;
    if (!state.count && (found = read(OPEN))) Object.assign(state, { count: Number(found[1]), index: 0, rows: -1 });
    else if (state.rows < 0 && state.index < state.count && (found = read(COLUMN[Number(last)]))) {
      const width = Number(found[1]), cap = Number(found[2]);
      if (width < LEAST_PX || cap !== width + (last ? 0 : GUTTER_PX)) return -1;
      state.sum = (state.index ? state.sum : 0) + cap;
      state.rows = 0;
    } else if (state.rows > 0 && (found = read(NEXT[Number(last)]))) {
      state.index++;
      state.rows = -1;
    } else if (state.count && state.index === state.count && (found = read(CLOSE))) {
      if (state.sum !== MAIL_BAND_PX) return -1;
      state.count = 0;
    } else return state.count && state.rows < 0 ? -1 : at;
    at += found[0].length;
  }
}

// The four ghost shapes, as the parser keeps a comment's text: without `<!--` and `-->`.
const GHOSTS = [GHOST_BAND, ghostColumn('§'), ghostNext(false), ghostNext(true), GHOST_CLOSE]
  .map((html) => new RegExp(`^${source(html.slice(4, -3), [WIDTH])}$`));
/** @typedef {{ tag: string, attrs: Map<string, string>, children: Part[], text?: string }} Part */
/** @param {Part | null | undefined} node @param {string} tag */
const only = (node, tag) => node?.children.length === 1 && node.children[0].tag === tag ? node.children[0] : null;
/** The `display` a style attribute sets; the last declaration wins. @param {string} [style] */
const display = (style = '') => style.split(';').map((rule) => rule.split(':'))
  .filter(([name]) => name.trim().toLowerCase() === 'display').at(-1)?.[1]?.trim().toLowerCase();

/** @type {WeakMap<Part, boolean>} */ const bands = new WeakMap();
/** Whether `node` is a band's centred div as the renderer writes it: the ghost table's four shapes in order around
 * two to nine column divs, whose widths of at least 120 px and gutters fill the band. @param {Part} node */
function isBand(node) {
  if (node.tag !== 'div' || node.attrs.get('style') !== BAND_STYLE) return false;
  if (!bands.has(node)) {
    /** @type {number[]} */ const widths = [];
    const shape = node.children.map(({ tag, text = '' }) => {
      if (tag === 'div') return 'd';
      const at = tag === '#conditional' ? GHOSTS.findIndex((re) => re.test(text)) : -1;
      if (at === 1) widths.push(Number(GHOSTS[1].exec(text)?.[1]));
      return 'bcnle'[at] ?? '?';
    }).join('');
    bands.set(node, /^b(?:cdn){1,8}cdle$/.test(shape) && widths.every((width) => width >= LEAST_PX) &&
      widths.reduce((sum, width) => sum + width + GUTTER_PX, -GUTTER_PX) === MAIL_BAND_PX);
  }
  return bands.get(node) ?? false;
}

/** Whether mail-compat.js's fluid-stack walk may find a table or comment `child` in `node`: a button's table in a cell
 * (mail-markup.js), Outlook's ghost table in a band, or a column's own stack in an inline-block div.
 * @param {Part} node @param {Part} child @param {boolean} topLevelBand */
export const nestedPart = (node, child, topLevelBand) => child.tag === '#conditional' ? topLevelBand && isBand(node)
  : child.tag === 'table' && (node.tag === 'td' ? !!only(only(only(child, 'tr'), 'td'), 'a')
    : node.tag === 'div' && display(node.attrs.get('style')) === 'inline-block');
