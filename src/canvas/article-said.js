// The words for one or more article blocks that are chosen, moved or can't move.
import { stepName } from '../model/block-said.js';
import { drawnOrder } from './article-order.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

/** The first of `ids` by name, and how many more: "Heading “Warm water” and 2 more blocks".
 * @param {Section} section @param {string[]} ids @param {FieldTitles} [fields] */
export function partName(section, ids, fields) {
  const name = stepName(section.blocks.find(block => ids.includes(block.id)), undefined, fields);
  const more = ids.length - 1;
  return more > 0 ? `${name} and ${more} more block${more > 1 ? 's' : ''}` : name;
}

/** Where `ids` stand: "Block 2 of 6.", "Blocks 2 to 4 of 6." or "Blocks 2, 4 and 5 of 6."
 * `frame`: as they are drawn there, when that isn't the order they are read in.
 * @param {Section} section @param {string[]} ids @param {string} [frame] */
export function partPlace(section, ids, frame = '') {
  const order = frame ? drawnOrder(section, frame).split('\0') : section.blocks.map(({ id }) => id);
  const at = order.flatMap((id, i) => ids.includes(id) ? [i + 1] : []);
  const first = at[0], last = at[at.length - 1], of = `of ${order.length}.`;
  if (at.length < 2) return `Block ${first} ${of}`;
  if (at.length > 2 && last - first === at.length - 1) return `Blocks ${first} to ${last} ${of}`;
  return `Blocks ${at.slice(0, -1).join(', ')} and ${last} ${of}`;
}

/** After a block's name, when it left the ones it stood beside. @param {number} step */
export const outOfRow = (step) => ` out of the row, to a line of its own ${step < 0 ? 'above' : 'below'} it.`;

/** That a move made in `frame` changed the order in the other layout too, or nothing when it didn't.
 * @param {Section} before @param {Section} after @param {string} frame */
export function pageFollows(before, after, frame) {
  const [other, name] = frame === 'compact' ? ['wide', 'wide'] : ['compact', 'phone'];
  return drawnOrder(before, other) === drawnOrder(after, other) ? '' : ` The ${name} page follows.`;
}

/** Why the blocks stay when a key would take one of them past the first or last place, as they are drawn in `frame`.
 * @param {Section} section @param {string[]} ids @param {number} step @param {string} frame
 * @param {FieldTitles} [fields] */
export function partStuck(section, ids, step, frame, fields) {
  const order = drawnOrder(section, frame).split('\0'), first = order[step < 0 ? 0 : order.length - 1];
  const edge = section.blocks.find(({ id }) => id === first);
  const why = `${stepName(edge, undefined, fields)} is already the ${step < 0 ? 'first' : 'last'} block`;
  return ids.length > 1 ? `${why}, so the selected blocks stay where they are.` : `${why}.`;
}
