// Which placed blocks sit side by side, read from their areas (one-based, end-exclusive [top, left, bottom, right]
// grid lines, as Web places them and Terminal projects them). Email and Terminal both lay a band out as columns, so
// they agree on what holds: a band is a run of blocks, in reading order, whose rows overlap; it is side by side when
// its blocks fall into two or more column ranges that never overlap and it reads column by column, top to bottom.
// What stands right below the last column and keeps inside its edges is that column too, read last as it is: a column
// longer than the ones before it.
// Items, areas and spans are read as own data: no getter or Array.prototype member runs, a prototype never supplies
// a key, a list length is read once and must be one, and a hostile proxy reads as no data instead of throwing.

/** The least width of a column that is read, and of one that only has numbers. */
export const LEAST_PX = 200, NUMBERS_PX = 120;

/** Where columns stand one below the other: whether each belongs to the one before it. A column of nothing but pictures
 * goes with the words before it, and a first one with the words after it; other columns stand alone.
 * @param {readonly boolean[]} pictures whether each column is only pictures @returns {boolean[]} */
export function belongs(pictures) {
  /** @type {boolean[]} */ const out = [];
  for (let i = 0; i < pictures.length; i += 1) {
    put(out, i, i > 0 && pictures[i] !== pictures[i - 1] && (pictures[i] || !out[i - 1]));
  }
  return out;
}

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ id: string, area?: unknown }} Placed */
/** @typedef {{ columns: string[][], spans: number[] }} Band */
/** @typedef {{ id: string, area: Area }} Item */

/** Puts `value` at `index` as data: no setter on a prototype runs, Object.prototype.get cannot make it an accessor.
 * @template T @param {T[]} list @param {number} index @param {T} value */
function put(list, index, value) {
  Object.defineProperty(list, index,
    Object.assign(Object.create(null), { value, writable: true, enumerable: true, configurable: true }));
}

/** The own data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (entry === undefined || !Object.hasOwn(entry, 'value')) return undefined;
    return !enumerable || entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A list's own length, read once, when it is a safe integer from 0 to 2^32 - 1; else -1. @param {unknown} list */
function lengthOf(list) {
  let isList = false;
  try {
    isList = Array.isArray(list);
  } catch {
    return -1;
  }
  const length = isList ? own(list, 'length', false) : -1;
  return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** The list's own index keys below `length`, ascending, so a sparse list is not walked hole by hole; null when a trap
 * throws. @param {unknown} list @param {number} length @returns {number[] | null} */
function indexes(list, length) {
  /** @type {PropertyKey[]} */ let keys;
  try {
    keys = Reflect.ownKeys(/** @type {object} */ (list));
  } catch {
    return null;
  }
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const index = typeof key === 'string' ? Number(key) : -1;
    if (!Number.isSafeInteger(index) || index < 0 || index >= length || String(index) !== key) continue;
    let at = out.length;
    for (; at > 0 && out[at - 1] > index; at -= 1) put(out, at, out[at - 1]);
    put(out, at, index);
  }
  return out;
}

/** A copy of `value` when it is an area: four own whole lines from 1, top before bottom, left before right.
 * @param {unknown} value @returns {Area | undefined} */
function areaOf(value) {
  if (lengthOf(value) !== 4) return undefined;
  /** @type {number[]} */ const area = [];
  for (let i = 0; i < 4; i += 1) {
    const line = own(value, i);
    if (!Number.isSafeInteger(line) || line < 1) return undefined;
    put(area, i, line);
  }
  return area[0] < area[2] && area[1] < area[3] ? /** @type {Area} */ (area) : undefined;
}

/** A stable copy of `items` ordered by area line `line`. @param {Item[]} items @param {number} line */
function sortedBy(items, line) {
  /** @type {Item[]} */ const out = [];
  for (let i = 0; i < items.length; i += 1) {
    let at = i;
    for (; at > 0 && out[at - 1].area[line] > items[i].area[line]; at -= 1) put(out, at, out[at - 1]);
    put(out, at, items[i]);
  }
  return out;
}

/** @param {Item[]} run @returns {Band | undefined} */
function columnsOf(run) {
  /** @type {{ left: number, right: number, items: Item[] }[]} */ const columns = [];
  const byLeft = sortedBy(run, 1);
  for (let i = 0; i < byLeft.length; i += 1) {
    const item = byLeft[i];
    const last = columns.length > 0 ? columns[columns.length - 1] : undefined;
    if (last !== undefined && item.area[1] < last.right) {
      last.right = Math.max(last.right, item.area[3]);
      put(last.items, last.items.length, item);
    } else {
      /** @type {Item[]} */ const items = [];
      put(items, 0, item);
      put(columns, columns.length, { left: item.area[1], right: item.area[3], items });
    }
  }
  if (columns.length < 2) return undefined;
  /** @type {string[][]} */ const ids = [];
  /** @type {number[]} */ const spans = [];
  let read = 0; // the run's next item in reading order: the band must read column by column
  for (let c = 0; c < columns.length; c += 1) {
    const stack = sortedBy(columns[c].items, 0);
    /** @type {string[]} */ const column = [];
    for (let k = 0; k < stack.length; k += 1, read += 1) {
      if (stack[k].id !== run[read].id) return undefined;
      put(column, k, stack[k].id);
    }
    put(ids, c, column);
    put(spans, c, columns[c].right - columns[c].left);
  }
  return { columns: ids, spans };
}

/** The side-by-side bands among `items`, in their order. An item without an own string id and area ends a band, and
 * so does a hole; what is no list has no bands.
 * @param {readonly Placed[]} items @returns {Band[]} */
export function sideBySide(items) {
  /** @type {Band[]} */ const bands = [];
  const length = lengthOf(items);
  const present = length < 0 ? null : indexes(items, length);
  if (present === null) return bands;
  /** `from`: the first run it could join, after a hole or a block with no place.
   * @type {{ items: Item[], top: number, bottom: number, from: number }[]} */ const runs = [];
  let open = 0; // the first run a later item may still join
  for (let i = 0, next = 0; i < present.length; i += 1) {
    const item = own(items, present[i]);
    const id = own(item, 'id');
    const area = typeof id === 'string' ? areaOf(own(item, 'area')) : undefined;
    if (present[i] !== next || area === undefined) open = runs.length;
    next = present[i] + 1;
    if (area === undefined) continue;
    // A block whose rows overlap an earlier run joins it, with every run after it (a tall block beside a stack).
    let at = open;
    for (; at < runs.length && !(area[0] < runs[at].bottom && runs[at].top < area[2]); at += 1);
    const run = { items: /** @type {Item[]} */ ([]), top: area[0], bottom: area[2], from: open };
    for (let r = at; r < runs.length; r += 1) {
      for (let k = 0; k < runs[r].items.length; k += 1) put(run.items, run.items.length, runs[r].items[k]);
      run.top = Math.min(run.top, runs[r].top);
      run.bottom = Math.max(run.bottom, runs[r].bottom);
    }
    put(run.items, run.items.length, { id, area });
    runs.length = at;
    put(runs, at, run);
  }
  for (let r = 0; r < runs.length; r += 1) {
    const { items: row, from } = runs[r], band = columnsOf(row);
    if (band === undefined) continue;
    const first = band.columns.length, last = edgesOf(row);
    let longer = false;
    for (; r + 1 < runs.length && runs[r + 1].from === from; r += 1) {
      const more = runs[r + 1].items;
      if (columnsOf(more) !== undefined || !continues(last, more, runs)) break;
      for (let k = 0; k < more.length; k += 1) {
        put(row, row.length, more[k]);
        last.end = Math.max(last.end, more[k].area[2]);
      }
      longer = true;
    }
    // What was taken in is inside the last column and below it: the columns are the same, and that one is longer.
    const all = longer ? columnsOf(row) : band;
    put(bands, bands.length, all !== undefined && all.columns.length === first ? all : band);
  }
  return bands;
}

/** @typedef {{ left: number, right: number, end: number }} Edges a column's sides, and where it ends */

/** The edges of a row's last column: that of the item read last, and of all that overlaps it across.
 * @param {Item[]} row @returns {Edges} */
function edgesOf(row) {
  const { area: at } = row[row.length - 1], last = { left: at[1], end: at[2], right: at[3] };
  for (let grew = true; grew;) {
    grew = false;
    for (let i = 0; i < row.length; i += 1) {
      const { area } = row[i];
      if (area[1] >= last.right || last.left >= area[3]) continue;
      if (area[1] >= last.left && area[3] <= last.right && area[2] <= last.end) continue;
      last.left = Math.min(last.left, area[1]);
      last.right = Math.max(last.right, area[3]);
      last.end = Math.max(last.end, area[2]);
      grew = true;
    }
  }
  return last;
}

/** Whether `more`, read right after a row of columns, only goes on below its last column: inside that column's edges,
 * and with nothing between that crosses them. @param {Edges} last @param {Item[]} more
 * @param {{ items: Item[] }[]} runs all there is on the page */
function continues({ left, right, end }, more, runs) {
  let top = Infinity;
  for (let i = 0; i < more.length; i += 1) {
    const { area } = more[i];
    if (area[0] < end || area[1] < left || area[3] > right) return false;
    top = Math.min(top, area[0]);
  }
  // Right below, there is no room for anything between.
  for (let r = 0; top > end && r < runs.length; r += 1) {
    for (let i = 0; i < runs[r].items.length; i += 1) {
      const { area } = runs[r].items[i];
      if (area[0] < top && area[2] > end && area[1] < right && left < area[3]) return false;
    }
  }
  return true;
}

/** Split `total` cells or pixels between columns in proportion to their spans, with `gutter` between each pair.
 * Undefined when a column would be narrower than `least` or than nothing or would not be finite, when `spans` is
 * not a list of own positive numbers, or when a size is not a finite number or the gutter is negative.
 * @param {readonly number[]} spans @param {number} total @param {number} gutter @param {number} least */
export function columnWidths(spans, total, gutter, least) {
  const count = lengthOf(spans);
  if (count < 1 || !Number.isFinite(total) || !Number.isFinite(gutter) || gutter < 0 || !Number.isFinite(least)) {
    return undefined;
  }
  /** @type {number[]} */ const shares = [];
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const span = own(spans, i);
    if (typeof span !== 'number' || !Number.isFinite(span) || span <= 0) return undefined;
    put(shares, i, span);
    sum += span;
  }
  if (!Number.isFinite(sum)) return undefined;
  const room = total - gutter * (count - 1);
  /** @type {number[]} */ const widths = [];
  let used = 0;
  // Round each column's edges, not its width, so the rounding never piles up in one column.
  for (let i = 0; i < count; i += 1) {
    const start = Math.round(room * used / sum);
    used += shares[i];
    const width = Math.round(room * used / sum) - start;
    // A span so wide that room times it overflows gives no finite width: refused, never Infinity.
    if (!Number.isFinite(width) || !(width >= least) || width < 0) return undefined;
    put(widths, i, width);
  }
  return widths;
}
