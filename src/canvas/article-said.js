// The words for one or more article blocks that are chosen, moved or can't move.
import { stepName } from '../model/block-said.js';
import { compactOrder, drawnOrder } from './article-order.js';
import { cannotFollow } from './phone-order.js';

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
const outOfRow = (step) => ` out of the row, to a line of its own ${step < 0 ? 'above' : 'below'} it`;

/** What a move shows: "Moved to block 2 of 6." or "Moved 3 blocks, now 2, 3 and 5 of 6." That the other page follows is
 * read out only. That it doesn't is shown, since the author wouldn't expect it. `short` is for a phone.
 * @param {Section} section @param {string[]} ids @param {string} [other] what otherPage says
 * @param {string} [frame] as in partPlace @param {number} [left] it stands above (-1) or below (1) its old row */
export function movedShown(section, ids, other = '', frame = '', left = 0) {
  const at = partPlace(section, ids, frame).replace(/^Blocks /, '').replace(/^B/, 'b');
  const [, page] = /The (\w+) page stays/.exec(other) ?? [];
  if (other.startsWith(OWN)) {
    const own = other === OWN ? 'Own order on the phone.' : 'Phone order: see View.';
    return left ? { shown: `Moved${outOfRow(left)}.${other}`, short: `Moved out of the row. ${own}` }
      : { shown: `${ids.length > 1 ? `Moved ${ids.length} blocks, now` : 'Moved to'} ${at}${other}`,
        short: `Moved to ${at.replace('block ', '')} ${own}` };
  }
  if (left) {
    const end = page ? `, not on the ${page} page.` : '.';
    return { shown: `Moved${outOfRow(left)}${end}`, short: `Moved out of the row${end}` };
  }
  const few = `Moved to ${at.replace('block ', '')}`;
  if (page) {
    const not = `, not on the ${page} page.`;
    return { shown: `Moved ${ids.length > 1 ? `${ids.length} blocks to ` : 'to '}${at.slice(0, -1)}${not}`,
      short: few.slice(0, -1) + not };
  }
  return { shown: ids.length > 1 ? `Moved ${ids.length} blocks, now ${at}` : `Moved to ${at}`, short: few };
}

/** The phone page has an order of its own that differs. The way back is offered beside it, or why there is none is
 * told after it. */
const OWN = ' The phone page keeps its own order.';

/** Whether a move made in `frame` changed the order in the other layout too.
 * @param {Section} before @param {Section} after @param {string} frame @param {FieldTitles} [fields] */
export function otherPage(before, after, frame, fields) {
  const [other, name] = frame === 'compact' ? ['wide', 'wide'] : ['compact', 'phone'];
  if (drawnOrder(before, other) !== drawnOrder(after, other)) return ` The ${name} page follows.`;
  const why = frame === 'compact' ? '' : cannotFollow(after, fields);
  if (why) return `${OWN} ${why}`;
  return frame !== 'compact' && compactOrder(after)?.different ? OWN : ` The ${name} page stays as it was.`;
}

/** What a move did, read out in full, and what is shown of it. A key and the mouse say the same.
 * @param {Section} before @param {Section} now @param {string} frame @param {string[]} ids @param {string} label
 * @param {{ grid?: boolean, left?: number, fields?: FieldTitles }} [how] `grid`: blocks are counted as they are drawn;
 * `left` as above
 * @returns {{ text: string, how: { shown: string, short: string, follow?: boolean } }} */
export function movedSaid(before, now, frame, ids, label, { grid = false, left = 0, fields } = {}) {
  const other = otherPage(before, now, frame, fields), places = now.layout.frames[frame]?.places;
  // On a phone page where a block has no place of its own, the order they are drawn in is another than the read one.
  const lacks = frame === 'compact' && places && now.blocks.some(({ id }) => !Object.hasOwn(places, id));
  const at = grid || lacks ? frame : '';
  // Past a block without a place of its own on the phone: the phone draws that one last, whatever goes past it.
  if (lacks && !grid && !left && other.endsWith('follows.')
    && drawnOrder(before, frame) === drawnOrder(now, frame)) {
    const only = 'on the wide page only.';
    return { text: `${label}, ${only}`, how: { shown: `Moved ${only}`, short: `Moved ${only}` } };
  }
  return { text: `${label}${left ? `${outOfRow(left)}.` : `. ${partPlace(now, ids, at)}`}${other}`,
    how: { ...movedShown(now, ids, other, at, left), ...(other === OWN && { follow: true }) } };
}

/** Why a drop changed nothing: the rows it left empty closed again. @param {Section} section @param {string[]} ids
 * @param {string} frame @param {FieldTitles} [fields] @returns {{ text: string, how: { short: string } }} */
export function stillSaid(section, ids, frame, fields) {
  const last = drawnOrder(section, frame).split('\0').at(-1) ?? '';
  return ids.includes(last)
    ? { text: partStuck(section, ids, 1, frame, fields), how: { short: 'Already at the bottom.' } }
    : { text: `${partName(section, ids, fields)} ${ids.length > 1 ? 'stay' : 'stays'} in place.`,
      how: { short: ids.length > 1 ? 'They stay in place.' : 'It stays in place.' } };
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
