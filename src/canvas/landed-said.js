// Where a moved block lands once the rows it leaves empty close (PR 433), in the words a keyboard move says
// (element/move-said.js) and Layout's Apply says too (chrome/block-inspector-place.js): why a block moved to row 2
// under an empty row 1 is in row 1. A drop and Layout's Apply also say an overlap they begin or end, as a key move
// does.
import { stepName } from '../model/block-said.js';
import { typeName } from '../model/block-type-name.js';
import { placeOf, resolvePlaces } from './grid.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

const closes = (/** @type {number} */ up) =>
  up === 1 ? 'The empty row above it closes.' : `The ${up} empty rows above it close.`;

/** Where block `id` starts in `section`, and the rows that closed above it since `open`, the same move with its
 * empty rows still there; '' when none closed. @param {Section} section @param {string} frame @param {string} id
 * @param {Section} open */
export function landedSaid(section, frame, id, open) {
  const area = placeOf(resolvePlaces(section, frame), id)?.area, was = placeOf(resolvePlaces(open, frame), id)?.area;
  const up = area && was ? was[0] - area[0] : 0;
  return up > 0 ? `Row ${area[0]}, column ${area[1]}. ${closes(up)}` : '';
}

const meets = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** The other blocks the moved ones cover in `section`, in its block order.
 * @param {Section} section @param {string} frame @param {string[]} ids */
function covered(section, frame, ids) {
  const places = resolvePlaces(section, frame), area = (/** @type {string} */ id) => placeOf(places, id)?.area;
  const covers = (/** @type {string} */ id) => ids.some((own) => area(own) && meets(area(own), area(id)));
  return section.blocks.filter(({ id }) => !ids.includes(id) && area(id) && covers(id));
}

/** "A", "A and B", "A, B and C". @param {string[]} names */
const listed = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** An overlap of `ids` that begins or ends between `before` (without it, every overlap is new) and `section`; ''
 * otherwise. `brief` names each block by its type only. @param {Section} section @param {string} frame
 * @param {string[]} ids @param {Section} [before] @param {FieldTitles} [fields] @param {boolean} [brief] */
export function overlapSaid(section, frame, ids, before, fields, brief = false) {
  const now = covered(section, frame, ids), was = before ? covered(before, frame, ids) : [];
  const name = (/** @type {(typeof now)[number]} */ block) => brief ? typeName(block.type) : stepName(block, undefined,
    fields);
  const names = (/** @type {typeof now} */ list) => listed([...new Set(list.map(name))]);
  return now.length && !was.length ? `Overlaps ${names(now)}: one hides part of the other.`
    : was.length && !now.length ? `No longer overlaps ${names(was)}.` : '';
}

/** What a drop or Layout's Apply says once block `id` lands in `section`: the rows that closed above it since `open`,
 * and an overlap begun or ended since `before`, with the row it starts in; '' when neither. The blocks it covers are
 * named by type, as the words come after the drop's own and Layout's sheet has little room at 200 % text on a phone.
 * `shown`: Layout's Row and Column fields show where the block is, so the row is left out unless rows closed.
 * @param {Section} section @param {string} frame @param {string} id @param {Section} open @param {Section} before
 * @param {boolean} [shown] */
export function landingSaid(section, frame, id, open, before, shown = false) {
  const overlap = overlapSaid(section, frame, [id], before, undefined, true);
  const area = placeOf(resolvePlaces(section, frame), id)?.area, at = !shown && overlap && area;
  const where = landedSaid(section, frame, id, open) || (at ? `Row ${area[0]}, column ${area[1]}.` : '');
  return [where, overlap].filter(Boolean).join(' ');
}
