// Which placed blocks sit side by side, read from their areas (one-based, end-exclusive [top, left, bottom, right]
// grid lines, as Web places them and Terminal projects them). Email and Terminal both lay a band out as columns, so
// they agree on what holds: a band is a run of blocks, in reading order, whose rows overlap; it is side by side when
// its blocks fall into two or more column ranges that never overlap and it reads column by column, top to bottom.

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ id: string, area?: unknown }} Placed */
/** @typedef {{ columns: string[][], spans: number[] }} Band */

/** @param {unknown} area @returns {area is Area} */
const isArea = (area) => Array.isArray(area) && area.length === 4 &&
  area.every((line) => Number.isSafeInteger(line) && line >= 1) && area[0] < area[2] && area[1] < area[3];

/** @param {{ id: string, area: Area }[]} run @returns {Band | undefined} */
function columnsOf(run) {
  /** @type {{ left: number, right: number, items: typeof run }[]} */ const columns = [];
  for (const item of run.toSorted((a, b) => a.area[1] - b.area[1])) {
    const last = columns.at(-1);
    if (last && item.area[1] < last.right) {
      last.right = Math.max(last.right, item.area[3]);
      last.items.push(item);
    } else columns.push({ left: item.area[1], right: item.area[3], items: [item] });
  }
  const ids = columns.map(({ items }) => items.toSorted((a, b) => a.area[0] - b.area[0]).map(({ id }) => id));
  if (columns.length < 2 || ids.flat().some((id, index) => id !== run[index].id)) return undefined;
  return { columns: ids, spans: columns.map(({ left, right }) => right - left) };
}

/** The side-by-side bands among `items`, in their order. An item without an area ends a band.
 * @param {readonly Placed[]} items @returns {Band[]} */
export function sideBySide(items) {
  /** @type {{ items: { id: string, area: Area }[], top: number, bottom: number }[]} */ const runs = [];
  let open = 0; // the first run a later item may still join
  for (const { id, area } of items) {
    if (!isArea(area)) {
      open = runs.length;
      continue;
    }
    // A block whose rows overlap an earlier run joins it, with every run after it (a tall block beside a stack).
    const at = runs.findIndex((run, index) => index >= open && area[0] < run.bottom && run.top < area[2]);
    const merged = at < 0 ? [] : runs.splice(at);
    runs.push({
      items: [...merged.flatMap((run) => run.items), { id, area }],
      top: Math.min(area[0], ...merged.map((run) => run.top)),
      bottom: Math.max(area[2], ...merged.map((run) => run.bottom)),
    });
  }
  return runs.flatMap(({ items }) => columnsOf(items) ?? []);
}

/** Split `total` cells or pixels between columns in proportion to their spans, with `gutter` between each pair.
 * Undefined when a column would be narrower than `least`.
 * @param {readonly number[]} spans @param {number} total @param {number} gutter @param {number} least */
export function columnWidths(spans, total, gutter, least) {
  const room = total - gutter * (spans.length - 1);
  const sum = spans.reduce((a, b) => a + b, 0);
  let used = 0;
  // Round each column's edges, not its width, so the rounding never piles up in one column.
  const widths = spans.map((span) => {
    const start = Math.round(room * used / sum);
    used += span;
    return Math.round(room * used / sum) - start;
  });
  return widths.every((width) => width >= least) ? widths : undefined;
}
