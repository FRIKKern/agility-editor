// For a measurement, never merged. The rounds of measure-undo-read.mjs, read over an equal distance too, and what that
// says. Nothing here needs a browser. measure-undo-read.mjs and its limits are those of the run that was red.
import { ARMS, judge, LIMITS, median, PLAIN, readPass, rowOf } from './measure-undo-read.mjs';

/** The four arms of the run that was red, and main with #1125 too, which has #1123 in it. */
export const ALL = [...ARMS, 'next'];
/** The arms of one round. In ten rounds on end each arm stands twice in every place, and follows each other arm twice.
 * @param {number} turn */
export function order(turn) {
  const arms = [0, 1, 4, 2, 3].map((i) => ALL[(i + turn) % ALL.length]);
  return Math.floor(turn / ALL.length) % 2 ? arms.reverse() : arms;
}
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

/** The verdict over an equal distance, by the rules at the top of measure-undo.mjs. Whatever is over a limit is told,
 * also where all is void, and so is each share that was left out. @param {any[]} rows
 * @returns {{ state: 'GREEN' | 'RED' | 'VOID', verdict: string, table: string[] }} */
export function judgeEqual(rows) {
  const each = shares(rows, 'equal'), good = each.filter(({ answers }) => answers), { near, noise } = LIMITS;
  const kept = rows.filter(({ share }) => good.some((one) => one.share === share));
  const { verdict: heard, table } = judge(kept.map(({ equal }) => equal));
  if (!rows.length) return { state: 'VOID', table, verdict: 'VOID: nothing is read' };
  const of = (/** @type {any[]} */ all, /** @type {string} */ what, /** @type {string[]} */ ...arms) =>
    all.filter(({ arm }) => arms.includes(arm)).flatMap(({ equal }) => equal[what]);
  const sum = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0);

  // Not measured: nobody can say what the rest is worth.
  const thin = rows.filter(({ equal }) => equal.gaps.length < 0.9 * PLAIN).map(({ share, arm }) => `${arm} ${share}`);
  const missing = [each.length < JOBS && `${each.length} of ${JOBS} shares are read`,
    thin.length && `too few rounds of ${thin.join(', ')}`].filter(Boolean);

  // No matter of time, so no machine is too uneven to tell: over all shares.
  const jumps = (/** @type {string} */ arm) => mean(of(rows, 'jumps', arm));
  const hang = sum(of(rows, 'hang', 'merged')), most = Math.max(...of(rows, 'big', 'merged'));
  const sure = [hang > LIMITS.hang && `data-hang changed ${hang} times`,
    most > LIMITS.big && `${most} big restyles in a round`,
    jumps('merged') > Math.max(jumps('without'), jumps('again')) && 'the label jumps more often'].filter(Boolean);

  // All rounds in one heap, as before, and each machine by itself.
  const gap = (/** @type {string} */ arm) => median(of(kept, 'gaps', arm)), base = (gap('without') + gap('again')) / 2;
  const heap = round(gap('merged') - base, 1000), own = round(mean(good.map(({ over }) => over)), 1000);
  const long = Math.max(0, ...[kept, rows].map((all) => 100 * sum(of(all, 'long', 'merged'))
    / sum(of(all, 'frames', 'merged'))).filter(Number.isFinite));
  const times = [heap > near && `${round(heap, 10)} ms slower`,
    long > LIMITS.long && `${long.toFixed(2)} per cent of its frames over 50 ms`].filter(Boolean);

  const label = (/** @type {string[]} */ ...arms) => mean(of(kept, 'label', ...arms));
  const [ours, theirs] = [label('merged'), label('without', 'again')];
  // A share may be too uneven to answer, but it takes no slow arm out of sight with it.
  const slower = each.map((one) => ({ ...one, by: round(one.merged - Math.max(one.without, one.again), 1000) }))
    .filter(({ by }) => by > near).map(({ share, by }) => `in share ${share} the merged arm is ${
      round(by, 10)} ms over the slower of the two without #1123`);
  const unsure = good.length < ANSWER ? [`${good.length} of ${each.length} shares can answer, and ${ANSWER} must`]
    : [heard.startsWith('VOID: ') && heard.slice(6),
      !(Math.abs(ours - theirs) <= WORK) && `the label moved ${round(ours, 10)} px in the merged arm and ${
        round(theirs, 10)} without #1123: not the same work`,
      (heap > near) !== (own > near) && `all rounds together are ${heap > near ? 'over' : 'within'} ${near} ms, and `
        + 'the shares by themselves are not: the machines are too unlike'].filter(Boolean);

  const state = missing.length ? 'VOID' : sure.length ? 'RED' : unsure.length ? 'VOID' : times.length ? 'RED'
    : slower.length ? 'VOID' : 'GREEN';
  const wrong = [...times, ...sure].join('; ');
  const told = wrong ? `the merged version: ${wrong}`
    : `the merged version is ${round(heap, 10)} ms over the ${round(base, 10)} without #1123`;
  const left = each.filter(({ answers }) => !answers).map(({ share, without, again, merged, apart }) =>
    `share ${share} is left out, the same code is ${round(apart, 10)} ms apart there: without ${without.toFixed(1)}, `
      + `again ${again.toFixed(1)}, with #1123 ${merged.toFixed(1)}`);
  const why = missing.length ? missing : unsure;
  const parts = [...state === 'VOID' ? [...why, ...slower, ...wrong ? [`besides, ${told}`] : []]
    : [told, ...why, ...slower],
    `The slow arm is ${round(gap('slow') - base, 10)} ms over`, `Each share by itself: ${signed(own)} ms on average`,
    ...left];
  const text = parts.map((part, i) => (i ? `${part[0].toUpperCase()}${part.slice(1)}` : part)).join('. ');
  return { state, table, verdict: `${state}: ${text}.` };
}
