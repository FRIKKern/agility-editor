// For a measurement, never merged. What the rounds of measure-main.mjs say. Nothing here needs a browser.
// The rules stand in words at the top of measure-main.mjs. They were set before any round was read.

/** `again` is `before` once more: how far those two are apart is noise. */
export const SIDES = ['before', 'again', 'main'];
/** What is scrolled. `by`: so many px, down if over 0. `pace`: px a turn of the wheel. `rounds`: of a side in
 * a job. */
export const CASES = {
  'panel, up': { by: -140, pace: 3, rounds: 24 },
  'long page, down': { by: 1000, pace: 8, rounds: 12 },
  'long page, up': { by: -900, pace: 8, rounds: 12 },
};
export const JOBS = 4;
/** frames: so many a side in each case, over all jobs. usable: so large a part of its rounds. apart: `before` and
 * `again` may differ by so much, in ms a frame. slower: so much over them is slower, in ms a frame. more: so many
 * points more stalls than the worse of them is slower, if chance can't give it (`room`). stalls: per
 * cent, the limit #1123 was held to. */
export const LIMITS = { frames: 2400, usable: 0.9, apart: 1, slower: 1, more: 0.3, stalls: 0.3 };
/** A frame that took longer, in ms, is a stall. */
const STALL = 50;

/** @typedef {{ job: number, turn: number, side: string, what: string, gaps?: number[], failed?: string }} Round */

/** The time from frame to frame, from the last frame that stood still to the first that is `by` px from it, or null if
 * it never came so far. @param {number[][]} rows when each frame began, and scrollY @param {number} by */
export function gapsOf(rows, by) {
  const first = rows.findIndex(([, y], i) => i > 0 && y !== rows[i - 1][1]);
  if (first < 0) return null;
  const from = rows[first - 1][1], way = Math.sign(by);
  const last = rows.findIndex(([, y], i) => i >= first && (y - from) * way >= Math.abs(by));
  if (last < 0) return null;
  return rows.slice(first, last + 1).map(([at], i) => Math.round((at - rows[first - 1 + i][0]) * 10) / 10);
}

/** All three sides once, in one of the six orders. @param {number} turn */
export function order(turn) {
  const from = turn % 3, sides = [0, 1, 2].map((i) => SIDES[(i + from) % 3]);
  return Math.floor(turn / 3) % 2 ? sides.reverse() : sides;
}

const sum = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0);
const mean = (/** @type {number[]} */ all) => sum(all) / all.length;
/** So large a part of the list is no larger than this. @param {number[]} list @param {number} part */
export function at(list, part) {
  const all = [...list].sort((a, b) => a - b);
  return all.length ? all[Math.max(0, Math.ceil(all.length * part) - 1)] : NaN;
}
const middle = (/** @type {number[]} */ list) => {
  const all = [...list].sort((a, b) => a - b), half = all.length >> 1;
  return all.length % 2 ? all[half] : (all[half - 1] + all[half]) / 2;
};

/** What one side did in one case. @param {Round[]} rounds @param {string} what @param {string} side */
export function sideOf(rounds, what, side) {
  const mine = rounds.filter((one) => one.what === what && one.side === side);
  const good = mine.filter((one) => one.gaps?.length), all = good.flatMap(({ gaps }) => gaps ?? []);
  return { side, rounds: mine.length, usable: good.length, frames: all.length,
    stalled: all.filter((gap) => gap > STALL).length,
    stalls: 100 * all.filter((gap) => gap > STALL).length / all.length, longest: at(all, 1),
    median: at(all, 0.5), most: at(all, 0.95), mean: mean(all) };
}
/** @param {ReturnType<typeof sideOf>} one */
const line = ({ side, rounds, usable, frames, stalls, longest, median, most, mean: ms }) =>
  `  ${side.padEnd(6)} ${frames} frames in ${usable} of ${rounds} rounds, ${stalls.toFixed(2)} % over ${STALL} ms, `
  + `longest ${longest.toFixed(1)}, median ${median.toFixed(1)}, 95th ${most.toFixed(1)}, mean ${ms.toFixed(1)} ms`;
/** @param {Round[]} rounds */
export const table = (rounds) => Object.keys(CASES).flatMap((what) =>
  [what, ...SIDES.map((side) => line(sideOf(rounds, what, side)))]);

/** The sides that were measured too little in one case, of `jobs` jobs. @param {Round[]} rounds @param {string} what
 * @param {number} [jobs] */
export function tooLittle(rounds, what, jobs = JOBS) {
  const planned = CASES[what].rounds * jobs, frames = LIMITS.frames * jobs / JOBS;
  return SIDES.map((side) => sideOf(rounds, what, side))
    .filter((one) => one.usable < LIMITS.usable * planned || one.frames < frames)
    .map((one) => `${one.side} has ${one.frames} frames in ${one.usable} rounds, and ${frames} in ${
      Math.ceil(LIMITS.usable * planned)} are needed`);
}

/** Turn by turn, on the same machine within seconds: ms a frame of `one` over the mean of `others`. The median of the
 * turns, and their mean. @param {Round[]} rounds @param {string} what @param {string} one @param {string[]} others */
function over(rounds, what, one, others) {
  /** @type {Map<string, Record<string, number>>} */ const turns = new Map();
  for (const { job, turn, side, gaps, what: its } of rounds) {
    if (its !== what || !gaps?.length) continue;
    const key = `${job} ${turn}`;
    turns.set(key, { ...turns.get(key), [side]: mean(gaps) });
  }
  const by = [...turns.values()].filter((sides) => [one, ...others].every((side) => side in sides))
    .map((sides) => sides[one] - mean(others.map((side) => sides[side])));
  return by.length ? [middle(by), mean(by)] : [NaN, NaN];
}
/** So many points apart two sides' stalls may be: twice what chance gives, and never under the limit.
 * @param {ReturnType<typeof sideOf>} one @param {ReturnType<typeof sideOf>} other */
const room = (one, other) => Math.max(LIMITS.more,
  200 * Math.sqrt(one.stalled + other.stalled) / Math.min(one.frames, other.frames));
const signed = (/** @type {number} */ n) => `${n < 0 ? '' : '+'}${n.toFixed(2)}`;

/** One case, by the rules. @param {Round[]} rounds @param {string} what
 * @returns {{ state: 'SLOWER' | 'NOT SLOWER' | 'NO ANSWER', text: string }} */
export function judge(rounds, what) {
  const [before, again, main] = SIDES.map((side) => sideOf(rounds, what, side));
  const noise = over(rounds, what, 'again', ['before']), own = over(rounds, what, 'main', ['before', 'again']);
  const worse = before.stalls > again.stalls ? before : again, more = main.stalls - worse.stalls;
  const unsure = tooLittle(rounds, what);
  // Written so that a number that is missing is no answer.
  if (!noise.every((ms) => Math.abs(ms) <= LIMITS.apart)) unsure.push(`the same code twice is ${
    noise.map(signed).join(' and ')} ms apart`);
  if (!(Math.abs(before.stalls - again.stalls) <= room(before, again))) {
    unsure.push('the same code twice stalls unequally');
  }
  const slower = own.some((ms) => ms > LIMITS.slower) || more > room(main, worse);
  const told = `main is ${own.map(signed).join(' (median) and ')} (mean) ms a frame over before, and has ${
    signed(more)} points of stalls over the worse of before and again. Its own stalls, ${
    main.stalls.toFixed(2)} %, are ${main.stalls > LIMITS.stalls ? 'OVER' : 'within'} the limit of ${LIMITS.stalls} %`;
  return { state: unsure.length ? 'NO ANSWER' : slower ? 'SLOWER' : 'NOT SLOWER',
    text: [...unsure, `${unsure.length && slower ? 'BESIDES, OVER A LIMIT: ' : ''}${told}`].join('; ') };
}

/** The rounds in the jobs' logs, each once. @param {string} log @returns {Round[]} */
export function roundsIn(log) {
  /** @type {Map<string, Round>} */ const found = new Map();
  for (const [, json] of log.matchAll(/ROUND (\{.*\})\s*$/gm)) {
    const one = JSON.parse(json);
    found.set([one.job, one.turn, one.side, one.what].join(), one);
  }
  return [...found.values()];
}

/** The answer from all jobs. @param {Round[]} rounds */
export function summary(rounds) {
  const jobs = new Set(rounds.map(({ job }) => job)).size;
  const all = Object.keys(CASES).map((what) => ({ what, ...judge(rounds, what) }));
  const good = jobs === JOBS && all.every(({ state }) => state === 'NOT SLOWER');
  return { good, text: [`${jobs} of ${JOBS} jobs are read${jobs === JOBS ? '' : ': NO ANSWER'}.`,
    ...all.map(({ what, state, text }) => `${what}: ${state}. ${text}.`), '', ...table(rounds)].join('\n') };
}
