// Terminal columns: from 100 cells, Web's side-by-side blocks (side-by-side.js) are panes in columns; readBands reads
// a frame back. Built-ins are taken at load; input is copied as own data, every own key checked, before use.
import { selectBorderCharset } from './tui-chrome.js';
import { CONTROLS, width } from './tui-cells.js';
import { columnWidths, sideBySide } from './side-by-side.js';

/** @typedef {{ id: string, area?: unknown }} Placed */
/** @typedef {{ rows: string[], heavy: boolean, cols: number, top: number, bottom?: number }} Pane */

const { apply, construct, defineProperty: define, getOwnPropertyDescriptor: describe, ownKeys } = Reflect;
const { isArray } = Array, { hasOwn } = Object, { isSafeInteger } = Number, { exec } = RegExp.prototype;
const { slice, repeat, indexOf, trimEnd } = String.prototype, TypeErr = TypeError, RangeErr = RangeError;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' }), { segment } = Intl.Segmenter.prototype;
const PROBE = apply(segment, GRAPHEMES, ['']), segments = Reflect.getPrototypeOf(PROBE)[Symbol.iterator];
const nextSegment = /** @type {any} */ (Reflect.getPrototypeOf(apply(segments, PROBE, []))).next, NONE = {};

export const WIDE_COLS = 100;
export const GUTTER = '  ';
const LIGHT = { top: /^┌─+┐$/u, bottom: /^└─+┘$/u, side: '│' };
const HEAVY = { top: /^┏━+┓$/u, bottom: /^┗━+┛$/u, side: '┃' };

const fail = (message, Kind = TypeErr) => construct(Kind, [message]);
const matches = (pattern, text) => !!apply(exec, pattern, [text]);
const whole = (value, least) => apply(isSafeInteger, undefined, [value]) && value >= least;
const put = (list, at, value) => apply(define, undefined,
  [list, at, { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
const push = (list, value) => put(list, list.length, value);
const sub = (text, ...range) => apply(slice, text, range);
const spaces = (count) => apply(repeat, ' ', [count]);

/** The own data value at `key`, or NONE. */
function own(value, key) {
  try {
    const entry = apply(describe, undefined, [value, key]);
    return entry && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : NONE;
  } catch {
    return NONE;
  }
}

/** A copy of a dense list with no extra own key, else null. */
function listOf(value) {
  let keys;
  try {
    if (!apply(isArray, undefined, [value])) return null;
    keys = apply(ownKeys, undefined, [value]);
  } catch {
    return null;
  }
  const length = own(value, 'length'), list = [];
  if (!whole(length, 0) || length > 0xffffffff || keys.length !== length + 1) return null;
  for (let i = 0, key, at, item; i < keys.length; i++) {
    if ((key = keys[i]) === 'length') continue;
    at = typeof key === 'string' ? +key : -1;
    if (!whole(at, 0) || at >= length || `${at}` !== key || (item = own(value, key)) === NONE) return null;
    put(list, at, item);
  }
  return list;
}

const idOf = (pane, id = own(pane, 'id')) => (typeof id === 'string' ? id : undefined);

function bandsOf(panes, cols) {
  const out = [], items = [];
  for (let at = 0; at < panes.length; at++) push(items, { __proto__: null, id: idOf(panes[at]),
    area: listOf(own(panes[at], 'area')) });
  for (let at = 0, bands = cols < WIDE_COLS ? [] : sideBySide(items), widths; at < bands.length; at++) {
    if ((widths = columnWidths(bands[at].spans, cols, 2, 30))) push(out, { columns: bands[at].columns, widths });
  }
  return out;
}

/** The bands at `cols`, with each column's width. @param {readonly Placed[]} panes @param {number} cols
 * @returns {{ columns: string[][], widths: number[] }[]} */
export function tuiBands(panes, cols) {
  const list = listOf(panes);
  return list && whole(cols, WIDE_COLS) ? bandsOf(list, cols) : [];
}

/** A band's columns, or one full-width pane, per group. @template {Placed} T @param {readonly T[]} panes
 * @param {number} cols @returns {{ columns: T[][], widths: number[] }[]} */
export function paneGroups(panes, cols) {
  const list = listOf(panes), groups = [];
  if (!list || !whole(cols, 4)) throw fail('panes must be an own list, cols >= 4');
  for (let at = 0, next = 0, bands = bandsOf(list, cols); at < list.length;) {
    const band = next < bands.length && bands[next].columns[0][0] === idOf(list[at]) ? bands[next++] : undefined;
    const columns = [], ids = band ? band.columns : [[0]];
    for (let c = 0, column = []; c < ids.length; c++, push(columns, column), column = []) {
      for (let p = 0; p < ids[c].length; p++) push(column, list[at++]);
    }
    push(groups, { columns, widths: band ? band.widths : [cols] });
  }
  return groups;
}

/** Draw a group; `rows(pane, width)` gives a pane's rows inside its border. @template T
 * @param {{ columns: T[][], widths: number[] }} group
 * @param {(pane: T, width: number) => string[]} rows @param {(pane: T) => boolean} focused */
export function drawGroup(group, rows, focused) {
  const columns = listOf(own(group, 'columns')), widths = listOf(own(group, 'widths')), drawn = [], out = [];
  if (!columns?.length || columns.length !== widths?.length) throw fail('a group needs a width per column');
  let height = 0;
  for (let c = 0, column, cols, lines, blank; c < columns.length; c++, push(drawn, { lines, blank })) {
    if (!(column = listOf(columns[c]))?.length || !whole((cols = widths[c]), 4)) throw fail('a column needs panes');
    lines = [];
    for (let p = 0, g, across, body; p < column.length; p++) {
      body = listOf(rows(column[p], cols)), g = selectBorderCharset({ focused: focused(column[p]) });
      across = apply(repeat, g.horizontal, [cols - 2]), blank = g.vertical + spaces(cols - 2) + g.vertical;
      push(lines, g.topLeft + across + g.topRight);
      for (let r = 0, room; r < (body?.length ?? 1); r++) {
        if (typeof body?.[r] !== 'string') throw fail('pane rows must be a list of strings');
        if ((room = cols - 4 - width(body[r])) < 0) throw fail('a terminal pane row cannot fit here', RangeErr);
        push(lines, `${g.vertical} ${body[r]}${spaces(room)} ${g.vertical}`);
      }
      push(lines, g.bottomLeft + across + g.bottomRight);
    }
    if (lines.length > height) height = lines.length;
  }
  // A shorter column's last pane takes blank rows.
  for (let at = 0; at < height; at++) {
    for (let c = 0, line; c < drawn.length; c++) {
      const { lines, blank } = drawn[c], last = lines.length - 1;
      line = at < last ? lines[at] : at < height - 1 ? blank : lines[last];
      c ? out[at] += GUTTER + line : push(out, line);
    }
  }
  return out;
}

/** The line cut at the slots' edges; undefined when a glyph straddles one. */
function cut(line, slots) {
  const parts = [''], iterator = apply(segments, apply(segment, GRAPHEMES, [line]), []);
  for (let at = 0, step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    const glyph = step.value.segment, start = at;
    at += width(glyph);
    for (let e = 0, edge; e < slots.length * 2; e++) {
      if ((edge = slots[e >> 1][e & 1 ? 'end' : 'start']) === start && start > 0) push(parts, '');
      if (edge > start && edge < at) return undefined;
    }
    parts[parts.length - 1] += glyph;
  }
  return parts;
}

const shape = (part) => (matches(LIGHT.top, part) ? LIGHT : matches(HEAVY.top, part) ? HEAVY : undefined);
const open = (border, cols, top) => ({ rows: [], heavy: border === HEAVY, cols, top, bottom: -1 });

/** The slots a band's top line opens: pane tops with a gutter between, edge to edge. */
function tops(line, cols, top) {
  const slots = [];
  for (let start = 0, end = 0, border; end < line.length; start = end + 2) {
    if ((end = apply(indexOf, line, [GUTTER, start])) < 0) end = line.length;
    if (!(border = shape(sub(line, start, end)))) return undefined;
    push(slots, { start, end, border, pane: open(border, end - start, top), done: [] });
  }
  return slots.length && line.length === cols ? slots : undefined;
}

/** A frame's panes in drawGroup's order; undefined, after `add`, when a line breaks the frame.
 * @param {string} text @param {number} cols @param {(code: string, path: string, message: string) => void} add
 * @returns {Pane[] | undefined} */
export function readBands(text, cols, add) {
  if (typeof text !== 'string') throw fail('a terminal frame must be text');
  const panes = [];
  let slots;
  for (let index = 0, from = 0, end = 0, parts; end >= 0; index++, from = end + 1) {
    end = apply(indexOf, text, ['\n', from]);
    const line = sub(text, from, end < 0 ? text.length : end), path = `lines[${index}]`;
    const broken = () => add('pane-border', path, 'a pane line is missing its border');
    if (matches(CONTROLS, line) || width(line) !== cols) return void add('line-width', path,
      'a pane line must occupy the requested cells and contain printable text');
    if (!slots && !(slots = tops(line, cols, index))) return void broken();
    if (slots[0].pane?.top === index) continue;
    if (!(parts = cut(line, slots))) return void broken();
    for (let at = 1; at < parts.length; at += 2) if (parts[at] !== GUTTER) return void broken();
    let left = false;
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s], part = parts[s * 2], { side, bottom } = slot.border, pane = slot.pane;
      if (!pane) {
        if (!(slot.border = shape(part))) return void broken();
        slot.pane = open(slot.border, part.length, index);
      } else if (matches(bottom, part)) {
        // Blank rows close a band's shorter columns.
        while (slots.length > 1 && pane.rows.length && pane.rows[pane.rows.length - 1] === '') pane.rows.length--;
        pane.bottom = index, slot.pane = undefined;
        push(slot.done, pane);
      } else if (sub(part, 0, 2) === `${side} ` && sub(part, -2) === ` ${side}`) {
        push(pane.rows, apply(trimEnd, sub(part, 2, -2), []));
      } else return void broken();
      left ||= !!slot.pane;
    }
    if (left) continue;
    for (let s = 0; s < slots.length; s++) for (let p = 0; p < slots[s].done.length;) push(panes, slots[s].done[p++]);
    slots = undefined;
  }
  if (slots) return void add('pane-border', 'lines', 'a pane is missing its closing border');
  return panes;
}
