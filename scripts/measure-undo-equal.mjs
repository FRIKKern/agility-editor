// For a measurement, never merged. The rounds of measure-undo-read.mjs, read over an equal distance too, and what that
// says. Nothing here needs a browser. measure-undo-read.mjs and its limits are those of the run that was red.
import { ARMS, judge, LIMITS, median, PLAIN, readPass, rowOf } from './measure-undo-read.mjs';

/** The four arms of the run that was red, and main with #1125 too, which has #1123 in it. */
export const ALL = [...ARMS, 'next'];
/** So many px every arm scrolls from its own start. It ends before the shortest arm is at scrollY 30, where the old
 * reading ends: in run 51705835708 no round with #1123 took less than the time of 168 px at the wheel's pace. */
export const DISTANCE = 140;
/** So many jobs, each on a machine of its own, and so many of them must be able to answer. */
export const JOBS = 4, ANSWER = 2;
/** The panel's label may move so many px more or less in the merged arm than without #1123, or the arms did not do the
 * same work. Each frame in which it moves costs more than one in which it stands. */
export const WORK = 5;

const round = (/** @type {number} */ n, by = 100) => Math.round(n * by) / by;
const signed = (/** @type {number} */ n) => `${n < 0 ? '' : '+'}${round(n).toFixed(2)}`;
const mean = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0) / all.length;

/** One round read both ways, from the same frames. `start`: scrollY where it began. `label`: how far the label
 * moved, in px.
 * @param {number[][]} rows as readPass has them @param {number} [distance] */
export function bothWays(rows, distance = DISTANCE) {
  const old = readPass(rows);
  const first = rows.findIndex(([, , y], i) => i > 0 && y !== rows[i - 1][2]);
  const from = rows[first - 1], last = first < 0 ? -1 : rows.findIndex(([, , y], i) => i >= first
    && y <= from[2] - distance);
  // It never came so far: such a round can't be held against the others.
  const start = from?.[2];
  if (last < 0) return { start, old, equal: { usable: false, short: true } };
  return { start, old,
    equal: { ...readPass(rows.slice(0, last + 1)), label: round(Math.abs(rows[last][3] - from[3]), 10) } };
}

/** What one share has of one arm, read both ways. @param {number} share @param {string} arm @param {any[]} rounds */
export function bothOf(share, arm, rounds) {
  const read = (/** @type {'old' | 'equal'} */ way) => rounds.map((one) => ({ ...one, ...one[way] }));
  const equal = read('equal'), mine = equal.filter((one) => one.arm === arm);
  const plain = mine.filter((one) => one.usable && !one.traced);
  const mid = (/** @type {number[]} */ list) => (list.length ? round(median(list), 10) : null);
  return { share, arm, old: rowOf(share, arm, read('old')), equal: { ...rowOf(share, arm, equal),
    label: mid(plain.map(({ label }) => label)), short: mine.filter((one) => one.short).length },
  start: mid(mine.flatMap(({ start }) => start ?? [])), grown: mid(mine.flatMap(({ by }) => by ?? [])) };
}

/** The rows with `arm` where the merged arm stands, so that the same rules judge it. @param {any[]} rows
 * @param {string} arm */
export const as = (rows, arm) => rows.filter((one) => one.arm === arm || !['merged', 'next'].includes(one.arm))
  .map((one) => (one.arm !== arm ? one : { ...one, arm: 'merged', old: { ...one.old, arm: 'merged' },
    equal: { ...one.equal, arm: 'merged' } }));

/** Each share by itself: how far apart the two arms without #1123 are, and how far over them the others.
 * @param {any[]} rows @param {'old' | 'equal'} way */
export function shares(rows, way) {
  return [...new Set(rows.map(({ share }) => share))].sort().map((share) => {
    const gap = (/** @type {string} */ arm) =>
      median(rows.find((one) => one.share === share && one.arm === arm)?.[way].gaps ?? []);
    const [without, again, merged, slow] = ['without', 'again', 'merged', 'slow'].map(gap);
    const base = (without + again) / 2, apart = round(Math.abs(without - again), 1000);
    return { share, without, again, merged, apart, over: merged - base, slow: slow - base,
      answers: apart <= LIMITS.noise };
  });
}

/** The verdict over an equal distance. The order and the rules are at the top of measure-undo.mjs.
 * @param {any[]} rows @returns {{ state: 'GREEN' | 'RED' | 'VOID', verdict: string, table: string[] }} */
export function judgeEqual(rows) {
  const each = shares(rows, 'equal'), good = each.filter(({ answers }) => answers);
  const kept = rows.filter(({ share }) => good.some((one) => one.share === share));
  const { state, verdict, table } = judge(kept.map(({ equal }) => equal));
  const say = (/** @type {'GREEN' | 'RED' | 'VOID'} */ now, /** @type {string} */ why) =>
    ({ state: now, verdict: `${now}: ${why}`, table });
  if (good.length < ANSWER) {
    return say('VOID', `${good.length} of ${each.length} shares can answer, and ${ANSWER} must. In the others the same `
      + `code twice is over ${LIMITS.noise} ms apart`);
  }
  const thin = kept.filter(({ equal }) => equal.gaps.length < 0.9 * PLAIN).map(({ share, arm }) => `${arm} ${share}`);
  if (thin.length) return say('VOID', `too few rounds of ${thin.join(', ')}`);
  if (state === 'VOID') return say(state, verdict.replace(/^VOID: /, ''));
  const label = (/** @type {string[]} */ ...arms) => mean(kept.filter(({ arm }) => arms.includes(arm))
    .map(({ equal }) => equal.label));
  const [ours, theirs] = [label('merged'), label('without', 'again')];
  if (!(Math.abs(ours - theirs) <= WORK)) {
    return say('VOID', `the label moved ${round(ours, 10)} px in the merged arm and ${round(theirs, 10)} without `
      + '#1123: not the same work');
  }
  // All rounds in one heap, as before, and each machine by itself, must say the same of the 1 ms.
  const own = round(mean(good.map(({ over }) => over)), 1000), heap = / ms slower/.test(verdict);
  const beside = `Each share by itself: ${signed(own)} ms on average`;
  if (heap !== own > LIMITS.near) {
    const others = verdict.replace(/^\w+: the merged version is /, '').replace(/[\d.]+ ms slower(; )?/, '')
      .replace(/\. The slow arm.*$/, '');
    if (state === 'RED' && others) return say('RED', `the merged version is ${others}. ${beside}`);
    return say('VOID', `all rounds together are ${heap ? 'over' : 'within'} ${LIMITS.near} ms, and the shares by `
      + `themselves are not: the machines are too unlike. ${beside}`);
  }
  return say(state, `${verdict.replace(/^\w+: /, '')} ${beside}.`);
}
