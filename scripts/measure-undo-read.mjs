// For a measurement, never merged. What the rounds of measure-undo.mjs say. Nothing here needs a browser.

/** Those of run 51662225659 on a phone, set on 24 December before that run, and not changed. In words at the top of
 * measure-undo.mjs. An arm's number is the median, over its rounds, of the mean time from frame to frame. `base` is the
 * middle of the two arms without #1123.
 * noise: those two may differ by so much, in ms, or the measurement is void.
 * near: the merged arm may be so much slower than base, in ms.
 * long: so many per cent of its frames may take more than 50 ms.
 * hang: so many times `data-hang` may change in all its rounds.
 * big: so many restyles of 50 elements or more it may have in a round.
 * tried: so many times a round `data-hang` must change in the slow arm, or nothing was tested.
 * shown: the slow arm must be so much slower, in ms, or the measurement can't see the fault.
 * enough: so many rounds of an arm must be usable, of 40. */
export const LIMITS = { noise: 1, near: 1, long: 0.3, hang: 0, big: 1, tried: 1, shown: 4, enough: 36 };
export const SHARES = 2;
/** In one share, for each arm. */
export const PLAIN = 20, TRACED = 3;
export const ARMS = ['without', 'again', 'slow', 'merged'];

/** A frame longer than LONG, in ms, is a stall. A pass with fewer frames than FEW tells nothing. A restyle of BIG
 * elements is a big one. JUMP: so much further than the page scrolled in a frame the label must move to have jumped. */
const LONG = 50, FEW = 6, BIG = 50, JUMP = 4;
const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;

/** @param {number[]} list */
export function median(list) {
  const all = list.filter(Number.isFinite).sort((a, b) => a - b), half = all.length >> 1;
  return !all.length ? NaN : all.length % 2 ? all[half] : (all[half - 1] + all[half]) / 2;
}

/** One pass, from its frames (press-frames.mjs): when each began, when it was drawn, scrollY, the label's top, Apply's
 * top, the panel's height. @param {number[][]} rows */
export function readPass(rows) {
  // From the last frame that stood still.
  const first = rows.findIndex(([, , y], i) => i > 0 && y !== rows[i - 1][2]);
  const moved = first < 0 ? [] : rows.slice(first - 1);
  const gaps = moved.slice(1).map(([at], i) => at - moved[i][0]);
  let moves = 0, jumps = 0;
  for (let i = 1; i < moved.length; i++) {
    const [, , y0, label0, apply0] = moved[i - 1], [, , y, label, apply] = moved[i], most = Math.abs(y - y0) + JUMP;
    if (Math.abs(label - label0) >= 1) moves++;
    if (Math.abs(label - label0) > most || Math.abs(apply - apply0) > most) jumps++;
  }
  return { usable: gaps.length >= FEW, frames: gaps.length, gap: gaps.length
    ? round1(gaps.reduce((all, gap) => all + gap, 0) / gaps.length) : NaN,
  long: gaps.filter((gap) => gap > LONG).length, moves, jumps };
}

/** How many big restyles there were between the pass's two marks in Chrome's trace. @param {any[]} events */
export function bigRestyles(events) {
  const mark = (/** @type {string} */ name) => events.find((one) => one.name === name
    && String(one.cat).includes('blink.user_timing'));
  const from = mark('pass scrolled'), to = mark('end scrolled');
  if (!from || !to) throw new Error('the trace has no marks');
  const all = events.filter(({ name, pid, tid, ts, args }) => ['UpdateLayoutTree', 'RecalculateStyles'].includes(name)
    && pid === from.pid && tid === from.tid && ts >= from.ts && ts <= to.ts && args?.elementCount !== undefined);
  if (!all.length) throw new Error('the trace tells of no restyle');
  return all.filter(({ args }) => args.elementCount >= BIG).length;
}

/** @typedef {{ share: number, arm: string, gaps: number[], frames: number, long: number, hang: number, big: number[],
 *   moves: number[], jumps: number[], failed: number }} Row */
/** What one share has of one arm, short enough for one line. @param {number} share @param {string} arm
 * @param {any[]} rounds @returns {Row} */
export function rowOf(share, arm, rounds) {
  const mine = rounds.filter((one) => one.arm === arm);
  const good = mine.filter((one) => one.usable);
  const plain = good.filter((one) => !one.traced);
  const sum = (/** @type {string} */ what, list = plain) => list.reduce((all, one) => all + one[what], 0);
  return { share, arm, gaps: plain.map(({ gap }) => gap), frames: sum('frames'), long: sum('long'),
    hang: sum('hang', good), big: good.filter((one) => one.traced).map(({ big }) => big),
    moves: plain.map(({ moves }) => moves), jumps: plain.map(({ jumps }) => jumps), failed: mine.length - good.length };
}

/** The arms with too few usable rounds in one share: the job is red. @param {Row[]} rows */
export const tooFew = (rows) => rows.filter(({ gaps, big }) => gaps.length < LIMITS.enough / SHARES || !big.length)
  .map(({ arm }) => arm);

/** The verdict, by the limits. @param {Row[]} rows
 * @returns {{ state: 'GREEN' | 'RED' | 'VOID', verdict: string, table: string[] }} */
export function judge(rows) {
  const of = (/** @type {string} */ arm) => rows.filter((one) => one.arm === arm);
  const list = (/** @type {string} */ arm, /** @type {'gaps' | 'big' | 'moves' | 'jumps'} */ what) =>
    of(arm).flatMap((one) => one[what]);
  const sum = (/** @type {string} */ arm, /** @type {'frames' | 'long' | 'hang'} */ what) =>
    of(arm).reduce((all, one) => all + one[what], 0);
  const mean = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0) / all.length;
  const gap = Object.fromEntries(ARMS.map((arm) => [arm, median(list(arm, 'gaps'))]));
  const base = (gap.without + gap.again) / 2, over = (/** @type {string} */ arm) => round1(gap[arm] - base);
  const table = ARMS.map((arm) => `${arm.padEnd(8)} ${list(arm, 'gaps').length} rounds, ${gap[arm].toFixed(1)} ms, ${
    sum(arm, 'long')} of ${sum(arm, 'frames')} frames over 50 ms, data-hang ${sum(arm, 'hang')}, big restyles ${
    list(arm, 'big').join() || 'none told'}, label moves ${mean(list(arm, 'moves')).toFixed(1)} and jumps ${
    mean(list(arm, 'jumps')).toFixed(1)} a round`);
  const say = (/** @type {'GREEN' | 'RED' | 'VOID'} */ state, /** @type {string} */ why) =>
    ({ state, table, verdict: `${state}: ${why}` });
  const few = ARMS.filter((arm) => list(arm, 'gaps').length < LIMITS.enough || !list(arm, 'big').length);
  if (few.length) return say('VOID', `too few rounds of ${few.join(', ')}`);
  if (Math.abs(gap.without - gap.again) > LIMITS.noise) {
    return say('VOID', `the two arms without #1123 are ${round1(Math.abs(gap.without - gap.again))} ms apart`);
  }
  const tried = list('slow', 'gaps').length + list('slow', 'big').length;
  if (sum('slow', 'hang') < LIMITS.tried * tried) {
    return say('VOID', `in the slow arm data-hang changed ${sum('slow', 'hang')} times in ${tried} rounds: `
      + 'nothing was tested');
  }
  if (gap.slow - base < LIMITS.shown) {
    return say('VOID', `the slow arm is only ${over('slow')} ms slower: the fault can't be seen`);
  }
  const share = 100 * sum('merged', 'long') / sum('merged', 'frames'), most = Math.max(...list('merged', 'big'));
  const jumps = (/** @type {string} */ arm) => mean(list(arm, 'jumps'));
  const wrong = [gap.merged - base > LIMITS.near && `${over('merged')} ms slower`,
    share > LIMITS.long && `${share.toFixed(2)} per cent of its frames over 50 ms`,
    sum('merged', 'hang') > LIMITS.hang && `data-hang changed ${sum('merged', 'hang')} times`,
    most > LIMITS.big && `${most} big restyles in a round`,
    jumps('merged') > Math.max(jumps('without'), jumps('again')) && 'the label jumps more often'].filter(Boolean);
  return say(wrong.length ? 'RED' : 'GREEN', `the merged version is ${wrong.length ? wrong.join('; ')
    : `${over('merged')} ms over the ${round1(base)} without #1123`}. The slow arm is ${over('slow')} ms over.`);
}
