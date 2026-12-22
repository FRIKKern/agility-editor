// Every text-owner case, dealt out to the browsers that run at the same time. TEXT_OWNER_ONLY picks cases by name: a
// pattern, such as "^Undo.* app$".
import { HOSTED } from './text-owner-host.mjs';
import { MOVES } from './text-owner-moves.mjs';
import { PANEL } from './text-owner-panel.mjs';
import { SAVING } from './text-owner-saving.mjs';

/** @typedef {import('./text-owner-saving.mjs').Case} Case */
/** @param {{ name: string, at: string }} each */
export const titleOf = (each) => `${each.name}, ${each.at}`;

/** @returns {Case[]} */
export function casesOf({ TEXT_OWNER_ONLY: only } = process.env) {
  const all = [...SAVING, ...HOSTED, ...MOVES, ...PANEL], wanted = new RegExp(only || '');
  if (new Set(all.map(titleOf)).size !== all.length) throw new Error('Two cases share a name.');
  return all.filter((each) => wanted.test(titleOf(each)));
}
/** @param {number} count @returns {Case[][]} */
export const dealt = (count, all = casesOf()) => Array.from({ length: count }, (_, at) =>
  all.filter((_, i) => i % count === at)).filter((part) => part.length);
