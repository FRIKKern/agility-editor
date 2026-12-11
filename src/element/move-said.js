// What a keyboard move or resize says once the canvas shows it: where one moved block now starts, or its size after a
// resize, and any overlap with another block that this key began or ended. Mouse drag lets blocks overlap too, so the
// move stands and the words say so at once, in Check page's terms, instead of waiting for Check page to find it. An
// overlap is said once when it begins and once when it ends, not on every key that keeps it.
import { resolvePlaces } from '../canvas/grid.js';
import { stepName } from '../model/block-said.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

const meets = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const count = (/** @type {number} */ n, /** @type {string} */ unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** The other blocks the moved ones cover in `section`, in its block order.
 * @param {Section} section @param {string} frame @param {string[]} ids */
function covered(section, frame, ids) {
  const places = resolvePlaces(section, frame);
  const covers = (/** @type {string} */ id) =>
    ids.some((own) => places[own] && meets(places[own].area, places[id].area));
  return section.blocks.filter(({ id }) => !ids.includes(id) && places[id] && covers(id));
}

/** "A", "A and B", "A, B and C". @param {string[]} names */
const listed = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** @param {Section} section the section after the key @param {string} frame @param {string[]} ids the moved blocks
 * @param {boolean} resize @param {FieldTitles} [fields] @param {Section} [before] the section before the key; without
 * it, every overlap is new @returns {string} */
export function moveSaid(section, frame, ids, resize, fields, before) {
  const area = resolvePlaces(section, frame)[ids[0]]?.area;
  if (!area) return '';
  const [r0, c0, r1, c1] = area;
  const where = ids.length > 1 ? ''
    : resize ? `${count(c1 - c0, 'column')} wide, ${count(r1 - r0, 'row')} tall.` : `Row ${r0}, column ${c0}.`;
  const now = covered(section, frame, ids), was = before ? covered(before, frame, ids) : [];
  const name = (/** @type {typeof now[number]} */ block) => stepName(block, undefined, fields);
  const idsOf = (/** @type {typeof now} */ list) => new Set(list.map(({ id }) => id));
  const [inNow, inWas] = [idsOf(now), idsOf(was)];
  const ended = was.filter(({ id }) => !inNow.has(id)).map(name);
  const began = now.filter(({ id }) => !inWas.has(id)).map(name);
  return [where, ended.length ? `No longer overlaps ${listed(ended)}.` : '',
    began.length ? `Overlaps ${listed(began)}: one hides part of the other.` : ''].filter(Boolean).join(' ');
}
