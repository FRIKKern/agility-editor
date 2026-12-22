// Where a moved block lands once the rows it leaves empty close (PR 433), in the words a keyboard move says
// (element/move-said.js) and Layout's Apply says too (chrome/block-inspector-place.js): why a block moved to row 2
// under an empty row 1 is in row 1. A drop and Layout's Apply also say an overlap they begin or end, as a key move
// does. Each call reads its sections, ids and fields once, as own data (landed-read.js): no getter, prototype member,
// trap or replaced built-in changes the words, and what cannot be read says nothing.
import { stepName } from '../model/block-said.js';
import { typeName } from '../model/block-type-name.js';
import { areaOf, items, listOf, own, ownOf, placesIn, put, record, seenMap } from './landed-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./landed-read.js').Seen} Seen */

const closes = (/** @type {number} */ up) =>
  up === 1 ? 'The empty row above it closes.' : `The ${up} empty rows above it close.`;

/** Block `id`'s area in copied `section`'s `frame`.
 * @param {unknown} section @param {string} frame @param {string} id */
function areaIn(section, frame, id) {
  const places = placesIn(section, frame);
  return ownOf(places, id) ? areaOf(places[id]) : undefined;
}

/** The words of `landedSaid` over copied data. @param {unknown} section @param {unknown} frame @param {unknown} id
 * @param {unknown} open */
function landed(section, frame, id, open) {
  if (typeof frame !== 'string' || typeof id !== 'string') return '';
  const area = areaIn(section, frame, id), was = areaIn(open, frame, id);
  const up = area && was ? was[0] - area[0] : 0;
  return area && up > 0 ? `Row ${area[0]}, column ${area[1]}. ${closes(up)}` : '';
}

/** Where block `id` starts in `section`, and the rows that closed above it since `open`, the same move with its
 * empty rows still there; '' when none closed. @param {Section} section @param {string} frame @param {string} id
 * @param {Section} open */
export function landedSaid(section, frame, id, open) {
  try {
    const seen = seenMap();
    return landed(own(section, seen), frame, id, own(open, seen));
  } catch {
    return '';
  }
}

const meets = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Whether copied list `list` holds `value`. @param {unknown[]} list @param {unknown} value */
function holds(list, value) {
  for (let i = 0; i < list.length; i += 1) if (list[i] === value) return true;
  return false;
}

/** How many cells blocks `a` and `b` share in copied `section`.
 * @param {unknown} section @param {string} frame @param {unknown} a @param {unknown} b */
function shared(section, frame, a, b) {
  const one = typeof a === 'string' && areaIn(section, frame, a);
  const two = typeof b === 'string' && areaIn(section, frame, b);
  if (!one || !two || !meets(one, two)) return 0;
  const least = (/** @type {number} */ x, /** @type {number} */ y) => x < y ? x : y;
  return (least(one[2], two[2]) - (one[0] > two[0] ? one[0] : two[0]))
    * (least(one[3], two[3]) - (one[1] > two[1] ? one[1] : two[1]));
}

/** Whether `a` is drawn over `b`: it has the higher layer, or the same one and comes later on the page.
 * @param {unknown} section @param {string} frame @param {string} a @param {string} b */
function over(section, frame, a, b) {
  const places = placesIn(section, frame), blocks = items(record(section).blocks);
  const layer = (/** @type {string} */ id) => {
    const { z } = record(places[id]);
    return typeof z === 'number' ? z : 0;
  };
  if (layer(a) !== layer(b)) return layer(a) > layer(b);
  for (let i = 0; i < blocks.length; i += 1) {
    const { id } = record(blocks[i]);
    if (id === a || id === b) return id === b;
  }
  return true;
}

/** The other blocks the moved ones cover in copied `section`, in its block order.
 * @param {unknown} section @param {string} frame @param {unknown[]} ids @returns {Record<string, unknown>[]} */
function covered(section, frame, ids) {
  const places = placesIn(section, frame);
  const area = (/** @type {unknown} */ id) => typeof id === 'string' && ownOf(places, id)
    ? areaOf(places[id]) : undefined;
  const blocks = items(record(section).blocks), found = listOf(0);
  for (let i = 0; i < blocks.length; i += 1) {
    const block = record(blocks[i]), id = block.id, at = area(id);
    if (!at || holds(ids, id)) continue;
    for (let j = 0; j < ids.length; j += 1) {
      const mine = area(ids[j]);
      if (mine && meets(mine, at)) {
        put(found, found.length, block);
        break;
      }
    }
  }
  return /** @type {Record<string, unknown>[]} */ (found);
}

/** "A", "A and B", "A, B and C", each name once. @param {string[]} names */
function listed(names) {
  const once = listOf(0);
  for (let i = 0; i < names.length; i += 1) if (!holds(once, names[i])) put(once, once.length, names[i]);
  let words = '';
  for (let i = 0; i < once.length; i += 1) {
    words += `${i === 0 ? '' : i === once.length - 1 ? ' and ' : ', '}${once[i]}`;
  }
  return words;
}

/** The words of `overlapSaid` over copied data. @param {unknown} section @param {unknown} frame @param {unknown} ids
 * @param {unknown} before @param {unknown} fields @param {unknown} brief @param {unknown} [each]
 * @param {string} [back] what takes it back */
function overlap(section, frame, ids, before, fields, brief, each, back = 'Undo takes it back.') {
  if (typeof frame !== 'string') return '';
  const moved = items(ids), now = covered(section, frame, moved);
  const was = before ? covered(before, frame, moved) : /** @type {Record<string, unknown>[]} */ (listOf(0));
  const names = (/** @type {Record<string, unknown>[]} */ list) => {
    if (brief === 'count' && list.length > 1) return `${list.length} blocks`;
    const all = /** @type {string[]} */ (listOf(list.length));
    for (let i = 0; i < list.length; i += 1) {
      const block = list[i];
      put(all, i, brief ? typeName(block.type)
        : stepName(/** @type {import('../model/types.js').Block} */ (/** @type {unknown} */ (block)), undefined,
          /** @type {FieldTitles | undefined} */ (fields)));
    }
    return listed(all);
  };
  // On an article nothing new is covered by a move, so what is left to say is that an old overlap got larger.
  const article = record(record(section).layout).article === true;
  const above = /** @type {Record<string, unknown>[]} */ (listOf(0));
  const below = /** @type {Record<string, unknown>[]} */ (listOf(0));
  for (let i = 0; i < now.length; i += 1) for (let j = 0; j < moved.length; j += 1) {
    const mine = /** @type {string} */ (moved[j]), other = /** @type {string} */ (now[i].id);
    const cells = shared(section, frame, mine, other), had = before ? shared(before, frame, mine, other) : 0;
    if (!cells || (article ? cells <= had : each ? had : was.length)) continue;
    const list = over(section, frame, mine, other) ? above : below;
    put(list, list.length, now[i]);
    break;
  }
  if (!above.length && !below.length) return was.length && !now.length ? `No longer overlaps ${names(was)}.` : '';
  if (brief === 'count' && above.length && below.length) {
    return `Overlaps ${above.length + below.length} blocks. ${back}`;
  }
  const covers = above.length ? `Covers ${names(above)}. ` : '';
  return `${covers}${below.length ? `Lies under ${names(below)}. ` : ''}${back}`;
}

/** An overlap of `ids` that begins or ends between `before` (without it, every overlap is new) and `section`; ''
 * otherwise. It says which blocks they cover, and which they lie under. `brief` names each block by its type only,
 * and with 'count' several by their number, for one line on a phone.
 * `each`: also when they lay on others already, and then only where one of them lies on a block it did not lie on
 * before. On an article it is always each, and an old overlap that got larger is said again.
 * @param {Section} section @param {string} frame @param {string[]} ids @param {Section} [before]
 * @param {FieldTitles} [fields] @param {boolean | 'count'} [brief] @param {boolean} [each]
 * @param {string} [back] what takes it back, when Undo doesn't */
export function overlapSaid(section, frame, ids, before, fields, brief = false, each = false, back = undefined) {
  try {
    const seen = seenMap();
    return overlap(own(section, seen), frame, own(ids, seen), own(before, seen), own(fields, seen),
      brief, each, back);
  } catch {
    return '';
  }
}

/** An overlap as `overlapSaid` says it with names, and how it is shown: only that, on the line the bar keeps free. A
 * second line would push the page down under the block. Null when there is none.
 * @param {Section} section @param {string} frame @param {string[]} ids @param {Section} [before]
 * @param {FieldTitles} [fields] @param {boolean} [each] @param {string} [back]
 * @returns {{ text: string, how: { shown: string, short: string } } | null} */
export function overlapShown(section, frame, ids, before, fields, each = false, back = undefined) {
  const text = overlapSaid(section, frame, ids, before, fields, false, each, back);
  return text ? { text,
    how: { shown: text, short: overlapSaid(section, frame, ids, before, fields, 'count', each, back) } } : null;
}

/** What a drop or Layout's Apply says once block `id` lands in `section`: the rows that closed above it since `open`,
 * and an overlap begun or ended since `before`, with the row it starts in; '' when neither. The blocks it covers are
 * named by type, as the words come after the drop's own and Layout's sheet has little room at 200 % text on a phone.
 * `shown`: Layout's Row and Column fields show where the block is, so the row is left out unless rows closed.
 * @param {Section} section @param {string} frame @param {string} id @param {Section} open @param {Section} before
 * @param {boolean} [shown] */
export function landingSaid(section, frame, id, open, before, shown = false) {
  try {
    const seen = seenMap(), now = own(section, seen), was = own(open, seen), prior = own(before, seen);
    if (typeof frame !== 'string' || typeof id !== 'string') return '';
    const ids = listOf(1);
    put(ids, 0, id);
    const said = overlap(now, frame, ids, prior, undefined, true);
    const area = areaIn(now, frame, id), at = !shown && said && area;
    const where = landed(now, frame, id, was) || (at ? `Row ${at[0]}, column ${at[1]}.` : '');
    return where && said ? `${where} ${said}` : where || said;
  } catch {
    return '';
  }
}
