import { sideBySide } from './side-by-side.js';

/** @param {unknown} value @param {PropertyKey} key */
function own(value, key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** The frame Terminal projects by default and both surfaces use to check Web placement.
 * @param {unknown} section @returns {string | undefined}
 */
export function referenceFrame(section) {
  const layout = own(section, 'layout');
  const frames = own(layout, 'mode') === 'place' ? own(layout, 'frames') : undefined;
  return frames && typeof frames === 'object'
    ? Object.keys(frames).find((name) => own(own(frames, name), 'ref') === true) : undefined;
}

/** The reference frame's track count and its placed blocks, in block order. @param {unknown} section */
function placedBlocks(section) {
  const blocks = own(section, 'blocks');
  const frame = own(own(own(section, 'layout'), 'frames'), referenceFrame(section) ?? '');
  const cols = own(frame, 'cols');
  const places = own(frame, 'places');
  if (!Array.isArray(blocks) || !Number.isSafeInteger(cols) || cols < 1 || !places) return { cols: 0, placed: [] };
  const placed = Array.from({ length: blocks.length }, (_, index) => own(own(blocks, index), 'id')).flatMap((id) => {
    if (typeof id !== 'string' || !id.trim()) return [];
    const area = own(own(places, id), 'area');
    if (!Array.isArray(area) || area.length !== 4 ||
      ![...area].every((line) => Number.isSafeInteger(line) && line >= 1)) return [];
    const [top, left, bottom, right] = area;
    return top < bottom && left < right && right <= cols + 1 ? [{ id, top, left, bottom, right }] : [];
  });
  return { cols, placed };
}

/** The Web reference frame's side-by-side bands (side-by-side.js), with the frame's track count.
 * @param {unknown} section */
export function webColumns(section) {
  const { cols, placed } = placedBlocks(section);
  return { cols, bands: sideBySide(placed.map(({ id, top, left, bottom, right }) => ({
    id, area: [top, left, bottom, right] }))) };
}

/** @typedef {{ top: number, left: number, bottom: number, right: number }} Box */
/** Whether two placed blocks share rows and no column. @param {Box} a @param {Box} b */
const beside = (a, b) => a.top < b.bottom && b.top < a.bottom && (a.right <= b.left || b.right <= a.left);
/** @param {unknown} section */
const readingPlaces = (section) => placedBlocks(section).placed.toSorted((a, b) => a.top - b.top || a.left - b.left);

/** The placement lost when side-by-side Web blocks become a single-column stack: the first such block in reading
 * order that the surface does not lay out in columns (`held`).
 * @param {unknown} section @param {ReadonlySet<string>} [held] */
export function webPlacementLoss(section, held = new Set()) {
  const placed = readingPlaces(section);
  const blockId = placed.find((a) => !held.has(a.id) && placed.some((b) => beside(a, b)))?.id;
  if (blockId === undefined) return undefined;
  return { path: 'layout', reason: 'Web placement becomes a single-column stack.', blockId };
}

/** Each group of blocks Web places side by side that the surface stacks in one column, in reading order: blocks that
 * share rows, joined through each other, with any of them not laid out in columns (`held`).
 * @param {unknown} section @param {ReadonlySet<string>} [held] @returns {string[][]} */
export function webStackGroups(section, held = new Set()) {
  const placed = readingPlaces(section);
  /** @type {Set<string>[]} */ let groups = [];
  for (const a of placed) {
    const ids = new Set([a.id, ...placed.filter((b) => beside(a, b)).map(({ id }) => id)]);
    if (ids.size < 2) continue;
    const joined = groups.filter((group) => [...group].some((id) => ids.has(id)));
    const merged = new Set([...joined.flatMap((group) => [...group]), ...ids]);
    groups = [...groups.filter((group) => !joined.includes(group)), merged];
  }
  return groups.map((group) => placed.map(({ id }) => id).filter((id) => group.has(id)))
    .filter((group) => group.some((id) => !held.has(id)))
    .sort((a, b) => placed.findIndex(({ id }) => id === a[0]) - placed.findIndex(({ id }) => id === b[0]));
}
