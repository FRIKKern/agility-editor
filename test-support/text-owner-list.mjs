// The text-owner cases that are red today (test-support/text-owner-today) against what a run gave.
import { isDeepStrictEqual } from 'node:util';

/** @typedef {{ case: string, at: string, passed: boolean, why: string[] }} Row */
/** @typedef {{ cases: string[], fails: string[], row?: number | null, why?: string }} Listed */

/** Every way the run differs from the list, one line each: a case that is wrong and isn't listed, one that is wrong in
 * another way than the list says, one that passes and is still listed, one that is listed twice, and one that is gone.
 * @param {Row[]} rows @param {Listed[]} list @param {string[]} all the name of every case there is */
export function against(rows, list, all) {
  const nameOf = (/** @type {Row} */ row) => `${row.case}, ${row.at}`;
  const listed = (/** @type {Row} */ row) => list.find((each) => each.cases.includes(nameOf(row)));
  const worse = rows.filter((row) => !row.passed
    && !isDeepStrictEqual([...row.why].sort(), listed(row)?.fails.toSorted()));
  const names = list.flatMap((each) => each.cases);
  return [
    ...worse.map((row) => `Not a known fault: ${nameOf(row)}: ${row.why.join('; ')}`),
    ...rows.filter((row) => row.passed && listed(row)).map((row) => `Passes now, take it off the list: ${nameOf(row)}`),
    ...names.filter((name, i) => names.indexOf(name) !== i).map((name) => `Listed twice: ${name}`),
    ...names.filter((name) => !all.includes(name))
      .map((name) => `On the list, but no such case: ${name}`),
  ];
}

/** The list for the box for formatted text: the same, but for the cases that are red for another reason there (`red`)
 * and those that are right there (`right`).
 * @param {Listed[]} today @param {{ red: Listed[], right: string[] }} rich @returns {Listed[]} */
export function withRich(today, { red, right }) {
  const other = new Set([...right, ...red.flatMap((each) => each.cases)]);
  return [...today.map((each) => ({ ...each, cases: each.cases.filter((name) => !other.has(name)) })), ...red];
}
