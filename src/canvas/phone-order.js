// The phone page's own order, in words: how it differs from the order the page is read in, as it is now. Nobody is said
// to have moved anything: an older page can have an order of its own for other reasons.
import { stepName } from '../model/block-said.js';
import { compactOrder, compactStack } from './article-order.js';
import { readCells, readElsewhere, readsDown } from './read-down.js';

/** @typedef {import('../model/types.js').Section} Section */

const APART = 'Blocks that stand beside or on top of each other on the phone will stand one below the other.';
const many = (/** @type {number} */ n) => `${n} block${n === 1 ? '' : 's'}`;

/** The longest row of `order` that `other` has in the same order: the blocks that needn't move.
 * @param {string[]} order @param {string[]} other @returns {Set<string>} */
function inPlace(order, other) {
  const at = order.map((id) => other.indexOf(id)), last = [], from = at.map(() => -1);
  at.forEach((to, i) => {
    let n = last.findIndex((k) => at[k] >= to);
    if (n < 0) n = last.length;
    if (n) from[i] = last[n - 1];
    last[n] = i;
  });
  const kept = new Set();
  for (let i = last.at(-1) ?? -1; i >= 0; i = from[i]) kept.add(order[i]);
  return kept;
}

/** Why a phone page with an order of its own can't follow the wide page now, and what the author can do; '' where it
 * can, or has no other order. @param {Section} section
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function cannotFollow(section, fields) {
  const phone = compactStack(section), elsewhere = phone?.different ? readElsewhere(section) : [];
  if (!elsewhere.length) return '';
  // The phone page may show the very order the wide page is drawn in.
  const cells = new Map(readCells(section)?.map((cell) => [cell.id, cell]));
  if (readsDown(phone.slots.map(([id]) => cells.get(id)))) return '';
  const block = section.blocks.find(({ id }) => id === elsewhere[0]);
  return elsewhere.length > 1
    ? `It can’t follow the wide page now: ${elsewhere.length} blocks there are read in other places than they stand. `
      + 'Move each of them on the wide page, even one step to the side, and it can.'
    : `It can’t follow the wide page now: ${stepName(block, undefined, fields)} is read in another place than it `
      + 'stands there. Move it on the wide page, even one step to the side, and it can.';
}

/** Null when the phone page shows the order the page is read in, or has none to go back to.
 * @param {Section} section @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ text: string, apart?: string, done?: string, short?: string } | null} `apart`: what the way back does
 * to blocks that share a row, or ''. `done`: said after it, and `short` where there is little room. Without `done`
 * there is no way back just now, and `text` says why */
export function phoneOrder(section, fields) {
  const phone = compactOrder(section);
  if (!phone?.different) {
    const why = cannotFollow(section, fields);
    return why ? { text: `The phone page has its own order. ${why}` } : null;
  }
  const order = section.blocks.map(({ id }) => id), there = phone.slots.map(([id]) => id);
  const kept = inPlace(there, order), moved = there.filter((id) => !kept.has(id)), [first] = moved;
  const block = section.blocks.find(({ id }) => id === first);
  const how = moved.length > 1 ? `${many(moved.length)} stand in other places than on the wide page.`
    : `${stepName(block, undefined, fields)} is block ${there.indexOf(first) + 1} there, and block ${
      order.indexOf(first) + 1} on the wide page.`;
  return { text: `The phone page has its own order. ${how}`, apart: phone.kind === 'stack' ? '' : APART,
    done: `The phone page follows the wide page again. ${many(moved.length)} moved.`,
    short: `The phone page follows. ${many(moved.length)} moved.` };
}
