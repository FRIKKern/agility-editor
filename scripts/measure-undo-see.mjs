// For a measurement, never merged. What the p-see rounds of measure-undo.mjs say. Nothing here needs a browser.
import { LIMITS } from './measure-undo-read.mjs';

/** The arms of the p-see rounds, and how many of each. */
export const SEE = ['without', 'mend', 'along'], SEEN = 20;
/** What a way of scrolling does not measure. Never 0. */
export const NOT = 'not measured';

/** @typedef {{ how: string, arm: string, rounds: number, inGap: number | string, went: number, back: number,
 *   lost: number | string, px: number, failed: number }} See */
/** The p-see rounds of one arm. `went`: the focus went on to Publish request. `inGap`: the page was scrolled on just
 * before that. `back`: the row put the page back. `lost`: p-see wasn't where a press would meet it. What no round has
 * asked for is told as not measured.
 * @param {string} how @param {string} arm @param {any[]} rounds @returns {See} */
export function seeOf(how, arm, rounds) {
  const mine = rounds.filter((one) => one.arm === arm), good = mine.filter((one) => !one.failed);
  const count = (/** @type {string} */ what) => good.filter((one) => one[what]).length;
  const asked = (/** @type {string} */ what) => (good.some((one) => one[what] !== undefined) ? count(what) : NOT);
  return { how, arm, rounds: good.length, inGap: asked('gap'), went: count('went'), back: count('back'),
    lost: asked('lost'), px: Math.max(0, ...good.map(({ back }) => back)), failed: mine.length - good.length };
}

/** @param {See[]} rows one way of scrolling */
export function judgeSee(rows) {
  const [{ how }] = rows, of = (/** @type {string} */ arm) => rows.find((one) => one.arm === arm);
  const without = of('without'), mend = of('mend'), along = of('along');
  if (!without || !mend || !along) return `p-see, ${how}: VOID, an arm is missing`;
  const few = rows.filter((one) => one.rounds < SEEN * 0.9).map(({ arm }) => arm);
  if (few.length) return `p-see, ${how}: VOID, too few rounds of ${few.join(', ')}`;
  const still = [mend, along].filter((one) => one.went < LIMITS.focus * one.rounds);
  if (still.length) {
    return `p-see, ${how}: VOID, the focus went on in only ${
      still.map((one) => `${one.went} of ${one.rounds} rounds of ${one.arm}`).join(' and ')}`;
  }
  const forced = how === 'forced';
  if (forced && !(Math.min(Number(mend.inGap), Number(along.inGap)) >= SEEN / 2)) {
    return `p-see, ${how}: VOID, the gap was met ${mend.inGap} and ${along.inGap} times of ${SEEN}`;
  }
  const each = (/** @type {'back' | 'lost'} */ what) => [mend, along, without].map((one) => (one[what] === NOT ? NOT
    : `${one[what]} of ${one.rounds}`));
  const [put, gone] = [each('back'), each('lost')];
  const said = `the page was put back in ${put[0]} rounds, with 57ff91b3 in ${put[1]}, without #1101 in ${put[2]}. `
    + `p-see lost: ${gone.every((one) => one === NOT) ? NOT : `${gone[0]}, with 57ff91b3 ${gone[1]}, without #1101 ${
      gone[2]}`}`;
  const say = (/** @type {string} */ verdict) => `p-see, ${how}: ${verdict}. ${said[0].toUpperCase()}${said.slice(1)}`;
  const back = mend.back >= LIMITS.least, chance = `fewer than ${LIMITS.least} rounds may be chance`;
  if (!forced) {
    if (!back) return say(mend.back ? `NOT SHOWN, ${chance}` : 'NOT SEEN');
    return say(along.back ? 'PUT BACK, with 57ff91b3 too' : 'PUT BACK, and never with 57ff91b3');
  }
  if ([mend, along, without].some(({ lost }) => typeof lost !== 'number')) return say('VOID, p-see was not looked for');
  const lost = Number(mend.lost) >= LIMITS.least;
  if (!lost && Number(along.lost) >= LIMITS.least) return say('LOST ONLY WITH 57ff91b3');
  if (!back && !lost) return say(mend.back || mend.lost ? `NOT SHOWN, ${chance}` : 'NOT SEEN');
  if (!lost) return say('PUT BACK, but p-see is not lost by it');
  if (!back) return say('LOST, but not because the page was put back: another cause');
  if (along.lost || along.back) return say('NOT MENDED');
  if (Number(mend.lost) - Number(without.lost) < LIMITS.least) return say('LOST WITHOUT #1101 TOO: no cause shown');
  return say('CAUSE SHOWN and mended');
}
