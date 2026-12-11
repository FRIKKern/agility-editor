// What a keyboard move or resize says once the canvas shows it: where one moved block now starts, or its size after a
// resize, and the first other block a moved one now covers. Mouse drag lets blocks overlap too, so the move stands
// and the words say so at once, in Check page's terms, instead of waiting for Check page to find it.
import { resolvePlaces } from '../canvas/grid.js';
import { stepName } from '../model/block-said.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

const meets = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const count = (/** @type {number} */ n, /** @type {string} */ unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** @param {Section} section the section after the key @param {string} frame @param {string[]} ids the moved blocks
 * @param {boolean} resize @param {FieldTitles} [fields] @returns {string} */
export function moveSaid(section, frame, ids, resize, fields) {
  const places = resolvePlaces(section, frame);
  const area = places[ids[0]]?.area;
  if (!area) return '';
  const [r0, c0, r1, c1] = area;
  const where = ids.length > 1 ? ''
    : resize ? `${count(c1 - c0, 'column')} wide, ${count(r1 - r0, 'row')} tall.` : `Row ${r0}, column ${c0}.`;
  const covers = (/** @type {string} */ id) =>
    ids.some((own) => places[own] && meets(places[own].area, places[id].area));
  const other = section.blocks.find(({ id }) => !ids.includes(id) && places[id] && covers(id));
  const overlap = other ? `Overlaps ${stepName(other, undefined, fields)}: one hides part of the other.` : '';
  return [where, overlap].filter(Boolean).join(' ');
}
