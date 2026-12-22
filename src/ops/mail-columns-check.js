// Whether a mail's columns are as mail-columns.js writes them: the validator (mail-markup.js) reads each row of them,
// and the compatibility check (mail-compat.js) walks their tables.
import {
  BAND_CLOSE, BAND_STYLE, bandOpen, COLUMN_AIR, columnClose, columnOpen, GHOST_BAND, GHOST_CLOSE, ghostColumn,
  ghostNext, GUTTER_PX, MAIL_BAND_PX, NUMBERS_AIR,
} from './mail-columns-markup.js';
import { NUMBERS_PX } from './side-by-side.js';

const WIDTH = '([1-9]\\d{0,2})', AIR = `(${NUMBERS_AIR}|${COLUMN_AIR})`;
const source = (/** @type {string} */ html, /** @type {string[]} */ groups) =>
  html.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/§/g, () => groups.shift() ?? '');
const pattern = (/** @type {string} */ html, /** @type {string[]} */ groups) => new RegExp(source(html, groups), 'y');
const OPEN = pattern(bandOpen('§'), ['([2-9])']);
const COLUMN = [false, true].map((last) => pattern(columnOpen('§', '§', last, '§'), [WIDTH, AIR, WIDTH, AIR]));
const NEXT = [false, true].map((last) => pattern(columnClose(last), []));
const CLOSE = pattern(BAND_CLOSE, []);

/** @typedef {{ count: number, index: number, rows: number, sum: number, air: string }} ColumnState */
/** @returns {ColumnState} */
export const columnState = () => ({ count: 0, index: 0, rows: -1, sum: 0, air: '' });

/** Read the column markup at `at` for the mail validator (mail-markup.js). Returns the offset after it, or -1 when
 * it is out of place: a band of two to nine columns, none empty or under 120 px, whose widths and gutters fill the
 * band, all with the same space over them.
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
      const width = Number(found[1]), cap = Number(found[3]);
      if (width < NUMBERS_PX || found[2] !== found[4] || (state.index && found[2] !== state.air)) return -1;
      if (cap !== width + (last ? 0 : GUTTER_PX)) return -1;
      state.sum = (state.index ? state.sum : 0) + cap;
      state.rows = 0;
      state.air = found[2];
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
const GHOSTS = [GHOST_BAND, ghostColumn('§', '§'), ghostNext(false), ghostNext(true), GHOST_CLOSE]
  .map((html) => new RegExp(`^${source(html.slice(4, -3), [WIDTH, AIR])}$`));
/** @typedef {{ tag: string, attrs: Map<string, string>, children: Part[], text?: string }} Part */
/** @param {Part | null | undefined} node @param {string} tag */
const only = (node, tag) => node?.children.length === 1 && node.children[0].tag === tag ? node.children[0] : null;
/** The `display` a style attribute sets; the last declaration wins. @param {string} [style] */
const display = (style = '') => style.split(';').map((rule) => rule.split(':'))
  .filter(([name]) => name.trim().toLowerCase() === 'display').at(-1)?.[1]?.trim().toLowerCase();

/** @type {WeakMap<Part, boolean>} */ const bands = new WeakMap();
/** Whether `node` is a band's div as the renderer writes it: the ghost table's four shapes in order around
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
    bands.set(node, /^b(?:cdn){1,8}cdle$/.test(shape) && widths.every((width) => width >= NUMBERS_PX) &&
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
