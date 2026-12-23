// The phone page's own order, in words: how it differs from the order the page is read in, as it is now. Nobody is said
// to have moved anything: an older page can have an order of its own for other reasons.
import { stepName } from '../model/block-said.js';
import { runSteps } from '../ops/run-steps.js';
import { compactOrder, compactStack, followArticle } from './article-order.js';
import { heldTogether, putRight, readCells, readsDown } from './read-down.js';
import { readAs } from './row-order.js';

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

/** How the phone page's own order differs, and the way back. Null when it shows the order the page is read in, or has
 * none to go back to. Where the page is read in another order than it stands on the wide page, the way back puts that
 * right too: Email and the live page follow it.
 * @param {Section} section @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ text: string, apart: string, done: string, short: string, reads: boolean, ops: () => any[] } | null}
 * `apart`: what it does to blocks that share a row on the phone, or ''. `done`: said after it, and `short` where there
 * is little room. `reads`: it changes the reading order */
export function phoneOrder(section, fields) {
  const phone = compactStack(section), cells = phone?.different ? readCells(section) : null;
  const name = (/** @type {string} */ id) =>
    stepName(section.blocks.find((block) => block.id === id), undefined, fields);
  if (!phone?.different || (!cells && !compactOrder(section))) return null;
  const order = section.blocks.map(({ id }) => id), there = phone.slots.map(([id]) => id);
  const apart = phone.kind === 'stack' ? '' : APART, own = 'The phone page has its own order. ';
  if (cells && !compactOrder(section)) {
    const held = heldTogether(section), right = putRight(cells, held), wanted = right.map(({ id }) => id);
    // The phone page may show just that order already.
    if (wanted.join() === there.join()) return null;
    if (right !== cells) {
      const kept = inPlace(order, wanted), moved = order.filter((id) => !kept.has(id));
      const other = moved.length > 1 ? `${many(moved.length)} in other places than you see them`
        : `${name(moved[0])} in another place than you see it`;
      const all = readsDown(right, () => held), both = 'The phone page and Email';
      return { text: `${own}Email also has ${other} on the wide page. This puts both right.`, apart, reads: true,
        done: all ? `${both} follow the wide page again.` : `${both} have the same order now.`,
        short: all ? 'Phone and Email follow the wide page.' : 'Phone and Email have the same order.',
        ops() {
          const { moves } = readAs(section, order, wanted), next = runSteps(section, moves);
          return [...moves, ...followArticle(next, compactStack(next))];
        } };
    }
  }
  const kept = inPlace(there, order), moved = there.filter((id) => !kept.has(id)), [first] = moved;
  const how = moved.length > 1 ? `${many(moved.length)} stand in other places than on the wide page.`
    : `${name(first)} is block ${there.indexOf(first) + 1} there, and block ${
      order.indexOf(first) + 1} on the wide page.`;
  return { text: `${own}${how}`, apart, reads: false,
    done: `The phone page follows the wide page again. ${many(moved.length)} moved.`,
    short: `The phone page follows. ${many(moved.length)} moved.`,
    ops: () => followArticle(section, phone) };
}
