// Every text-owner case, dealt out to the browsers that run at the same time. TEXT_OWNER_ONLY picks cases by name: a
// pattern, such as "^Undo.* app$". TEXT_OWNER_PART=1/2 picks every second case, and 2/2 the others.
import { BOXES } from './text-owner-boxes.mjs';
import { HOSTED } from './text-owner-host.mjs';
import { LOST } from './text-owner-lost.mjs';
import { MEANWHILE, MOVES } from './text-owner-meanwhile.mjs';
import { PAGES } from './text-owner-pages.mjs';
import { PANEL } from './text-owner-panel.mjs';
import { REFUSED } from './text-owner-refused.mjs';
import { SAVING } from './text-owner-saving.mjs';
import { SIZES } from './text-owner-size.mjs';
import { STEPS } from './text-owner-steps.mjs';
import { TOLD_CASES } from './text-owner-told.mjs';

/** @typedef {import('./text-owner-saving.mjs').Case} Case */
/** @param {{ name: string, at: string }} each */
export const titleOf = (each) => `${each.name}, ${each.at}`;

/** @returns {Case[]} */
export function casesOf({ TEXT_OWNER_ONLY: only, TEXT_OWNER_PART: part = '1/1' } = process.env) {
  const all = [...SAVING, ...STEPS, ...HOSTED, ...MOVES, ...BOXES, ...SIZES, ...MEANWHILE, ...PAGES, ...TOLD_CASES,
    ...LOST, ...REFUSED, ...PANEL], wanted = new RegExp(only || '');
  if (new Set(all.map(titleOf)).size !== all.length) throw new Error('Two cases share a name.');
  const [at, count] = part.match(/^(\d+)\/(\d+)$/)?.slice(1).map(Number) ?? [];
  if (!(at >= 1 && at <= count)) throw new Error(`Say which part, as in 1/2, not ${part}.`);
  return all.filter((each) => wanted.test(titleOf(each))).filter((_, i) => i % count === at - 1);
}
/** @param {number} count @returns {Case[][]} */
export const dealt = (count, all = casesOf()) => Array.from({ length: count }, (_, at) =>
  all.filter((_, i) => i % count === at)).filter((part) => part.length);
