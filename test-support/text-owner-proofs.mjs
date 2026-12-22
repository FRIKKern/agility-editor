// Everything that scripts/text-owner-proof.mjs breaks, and in which case. scripts/checks/proof-lines.mjs reads it too.
import { BREAKS } from './text-owner-breaks.mjs';
import { casesOf, titleOf } from './text-owner-cases.mjs';
import { NINE } from './text-owner-nine.mjs';
import { SIX } from './text-owner-six.mjs';

/** Every case, by its name. */
export const CASES = new Map(casesOf({}).map((each) => [titleOf(each), each]));

/** @type {{ title: string, name: string, broken: { files?: [string, string, string][] }, wrong?: RegExp }[]} */
export const PROOFS = [
  ...[...NINE.map((each) => ['review 1', each]), ...SIX.map((each) => ['review 2', each])]
    .flatMap(([review, [point, what, names, broken, wrong]]) => names.map((/** @type {string} */ name) => ({
      title: `${review}, ${point}, ${what}: ${name}`, name, broken, wrong }))),
  ...BREAKS.map(([name, broken, wrong]) => ({ title: name, name, broken, wrong })),
];
