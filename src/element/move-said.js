// What a keyboard move or resize says once the canvas shows it: where one moved block now starts, or its size after a
// resize, and an overlap as it begins or ends. Mouse drag lets blocks overlap too, so the move stands and the words
// say so at once, in Check page's terms, instead of waiting for Check page to find it. The overlap is said once, on
// the key that first lands the block on others, and once more on the key that leaves it clear: a move over a run of
// blocks names the first it lands on and the last it leaves, not each one in between. A move closes the rows it
// leaves empty, as a drag does (PR 433), so the words say where the block is once they close, and why it is still in
// row 1 after Alt+Down. A key that cannot move or resize the block says why, so the press is never silent.
import { resolvePlaces } from '../canvas/grid.js';
import { landedSaid } from '../canvas/landed-said.js';
import { stepName } from '../model/block-said.js';

export { landedSaid };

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

const MOVE = { ArrowLeft: 'at the left edge', ArrowRight: 'at the right edge', ArrowUp: 'in row 1' };
const SIZE = { ArrowLeft: '1 column wide', ArrowUp: '1 row tall', ArrowRight: 'as wide as it can go' };

/** Why a move or resize key changed nothing. @param {Section} section @param {string[]} ids
 * @param {{ key: string, shiftKey?: boolean }} ev @param {FieldTitles} [fields] @returns {string} */
export function stuckSaid(section, ids, ev, fields) {
  const group = ids.length > 1, resize = !!ev.shiftKey && !group;
  const block = section.blocks.find(({ id }) => id === ids[0]);
  const who = group ? 'The selected blocks' : stepName(block, undefined, fields);
  const why = /** @type {Record<string, string>} */ (resize ? SIZE : MOVE)[ev.key];
  return why ? `${who} ${group ? 'are' : 'is'} already ${why}.` : `${who} can't ${resize ? 'grow' : 'move'} that way.`;
}

/** "A", "A and B", "A, B and C". @param {string[]} names */
const listed = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** @param {Section} section the section after the key @param {string} frame @param {string[]} ids the moved blocks
 * @param {boolean} resize @param {FieldTitles} [fields] @param {Section} [before] the section before the key; without
 * it, every overlap is new @param {Section} [open] the section after the key, before its empty rows closed
 * @returns {string} */
export function moveSaid(section, frame, ids, resize, fields, before, open) {
  const area = resolvePlaces(section, frame)[ids[0]]?.area;
  if (!area) return '';
  const [r0, c0, r1, c1] = area;
  const where = ids.length > 1 ? ''
    : resize ? `${count(c1 - c0, 'column')} wide, ${count(r1 - r0, 'row')} tall.`
      : (open && landedSaid(section, frame, ids[0], open)) || `Row ${r0}, column ${c0}.`;
  const now = covered(section, frame, ids), was = before ? covered(before, frame, ids) : [];
  const names = (/** @type {typeof now} */ list) => listed(list.map((block) => stepName(block, undefined, fields)));
  const overlap = now.length && !was.length ? `Overlaps ${names(now)}: one hides part of the other.`
    : was.length && !now.length ? `No longer overlaps ${names(was)}.` : '';
  return [where, overlap].filter(Boolean).join(' ');
}
