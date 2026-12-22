// Every case, in the groups that each run in a browser of their own. ONE_TEXT_CASES names a file of other texts to
// paste instead, and ONE_TEXT_ONLY picks cases by name: a pattern, such as "^T9|^L6, middle".
import { JOURNEY_CASES } from './one-text-journeys.mjs';
import { KEY_CASES } from './one-text-keys.mjs';
import { pasteCases } from './one-text-pastes.mjs';
import { PHONE_CASES } from './one-text-phone.mjs';

/** @typedef {import('./one-text-case.mjs').Case} Case */
/** @param {{ name: string, place: string }} each */
export const titleOf = (each) => `${each.name}, ${each.place}`;

/** @returns {[string, Case[]][]} */
export function groupsOf({ ONE_TEXT_CASES: file, ONE_TEXT_ONLY: only } = process.env) {
  const pastes = pasteCases(file), places = [...new Set(pastes.map((each) => each.place))];
  /** @type {[string, Case[]][]} */ const all = places.map((place) =>
    [`pasted: ${place}`, pastes.filter((each) => each.place === place)]);
  if (!file) all.push(['keys', KEY_CASES], ['longer', [...JOURNEY_CASES, ...PHONE_CASES]]);
  const wanted = new RegExp(only || '');
  return all.map(([name, cases]) => /** @type {[string, Case[]]} */ ([name, cases.filter((each) =>
    wanted.test(titleOf(each)))])).filter(([, cases]) => cases.length);
}
