// For a measurement, never merged. What the rounds of measure-undo.mjs say. Nothing here needs a browser.

/** Set on 24 December, before the first run: the phone's by the reader and O1, the others after the reader's second
 * look. In words at the top of measure-undo.mjs. An arm's number is the median, over its rounds, of the mean time from
 * frame to frame. `base` is the middle of the two arms without #1101.
 * noise: those two may differ by so much, in ms, or the window is void.
 * near: the mend's arm may be so much slower than base, in ms.
 * long: so many per cent of its frames may take more than 50 ms. Wide: so much more than in the arms without #1101.
 * hang: so many times `data-hang` may change in all its rounds.
 * big: so many restyles of 50 elements or more it may have in a round. Wide: so many more than the arms without #1101.
 * tried: so many times a round `data-hang` must change without the mend, or nothing was tested and the window is void.
 * shown: #1101 without the mend must be so much slower on a phone, in ms, or there is no fault to mend.
 * enough: so many rounds of an arm must be usable in each window, of 40.
 * focus: in so large a share of the p-see rounds the focus must have gone on, or they are void.
 * least: in so many rounds of 20 p-see must be lost, or the page put back, to count as seen. Fewer may be chance. */
export const LIMITS = { noise: 1, near: 1, long: 0.3, hang: 0, big: 1, tried: 1, shown: 4, enough: 36, focus: 0.5,
  least: 6 };
export const SHARES = 5;
/** In one share, for each arm and window. */
export const PLAIN = 8, TRACED = 1;
export const ARMS = ['without', 'again', 'with', 'mend', 'no-rule'];
/** A phone, and a window with room in the row where a long message hangs. */
export const WINDOWS = { phone: 375, wide: 1024 };
const UNMEASURED = `not measured at ${WINDOWS.wide} px`;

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

/** @typedef {{ share: number, window: string, arm: string, gaps: number[], frames: number, long: number, hang: number,
 *   big: number[], moves: number[], jumps: number[], failed: number }} Row */
/** What one share has of one arm in one window, short enough for one line. @param {number} share
 * @param {string} window @param {string} arm @param {any[]} rounds @returns {Row} */
export function rowOf(share, window, arm, rounds) {
  const mine = rounds.filter((one) => one.window === window && one.arm === arm);
  const good = mine.filter((one) => one.usable);
  const plain = good.filter((one) => !one.traced);
  const sum = (/** @type {string} */ what, list = plain) => list.reduce((all, one) => all + one[what], 0);
  return { share, window, arm, gaps: plain.map(({ gap }) => gap), frames: sum('frames'), long: sum('long'),
    hang: sum('hang', good), big: good.filter((one) => one.traced).map(({ big }) => big),
    moves: plain.map(({ moves }) => moves), jumps: plain.map(({ jumps }) => jumps), failed: mine.length - good.length };
}

/** The phone's arms with too few usable rounds in one share: the job is red. Wide never makes it so.
 * @param {Row[]} rows */
export const tooFew = (rows) => rows.filter(({ window, gaps, big }) => window === 'phone'
  && (gaps.length < PLAIN - 1 || !big.length)).map(({ window, arm }) => `${window} ${arm}`);

/** One window's verdict, by the limits. A void wide window says that it wasn't measured. @param {Row[]} rows
 * @param {string} window */
export function judge(rows, window) {
  const of = (/** @type {string} */ arm) => rows.filter((one) => one.window === window && one.arm === arm);
  const list = (/** @type {string} */ arm, /** @type {'gaps' | 'big' | 'moves' | 'jumps'} */ what) =>
    of(arm).flatMap((one) => one[what]);
  const sum = (/** @type {string} */ arm, /** @type {'frames' | 'long' | 'hang'} */ what) =>
    of(arm).reduce((all, one) => all + one[what], 0);
  const total = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0);
  const gap = Object.fromEntries(ARMS.map((arm) => [arm, median(list(arm, 'gaps'))]));
  const base = (gap.without + gap.again) / 2, over = (/** @type {string} */ arm) => round1(gap[arm] - base);
  const table = ARMS.map((arm) => {
    const { length } = list(arm, 'gaps'), each = (/** @type {'moves' | 'jumps'} */ what) =>
      (total(list(arm, what)) / length).toFixed(1);
    return `${window} ${arm.padEnd(8)} ${length} rounds, ${gap[arm].toFixed(1)} ms, ${sum(arm, 'long')} of ${
      sum(arm, 'frames')} frames over 50 ms, data-hang ${sum(arm, 'hang')}, big restyles ${
      list(arm, 'big').join() || 'none told'}, label moves ${each('moves')} and jumps ${each('jumps')} a round`;
  });
  const wide = window === 'wide';
  const say = (/** @type {'GREEN' | 'RED' | 'VOID'} */ state, /** @type {string} */ why) => ({ state, table,
    verdict: `${window}: ${state}, ${state === 'VOID' && wide ? `${UNMEASURED}: ` : ''}${why}` });
  const few = ARMS.filter((arm) => list(arm, 'gaps').length < LIMITS.enough || !list(arm, 'big').length);
  if (few.length) return say('VOID', `too few rounds of ${few.join(', ')}`);
  if (Math.abs(gap.without - gap.again) > LIMITS.noise) {
    return say('VOID', `the two arms without #1101 are ${round1(Math.abs(gap.without - gap.again))} ms apart`);
  }
  const tried = list('with', 'gaps').length + list('with', 'big').length;
  if (sum('with', 'hang') < LIMITS.tried * tried) {
    return say('VOID', `without the mend data-hang changed ${sum('with', 'hang')} times in ${tried} rounds: `
      + 'nothing was tested');
  }
  if (!wide && over('with') < LIMITS.shown) {
    return say('VOID', `without the mend #1101 is only ${over('with')} ms slower: nothing to mend`);
  }
  // At 1024 px nobody has measured what the page does without #1101. So there its own arms say what is usual.
  const longs = (/** @type {string[]} */ ...arms) => 100 * total(arms.map((arm) => sum(arm, 'long')))
    / total(arms.map((arm) => sum(arm, 'frames')));
  const bigs = (/** @type {string[]} */ ...arms) => Math.max(...arms.flatMap((arm) => list(arm, 'big')));
  const share = longs('mend'), most = bigs('mend');
  const usual = wide ? { long: longs('without', 'again'), big: bigs('without', 'again') } : { long: 0, big: 0 };
  const than = (/** @type {string} */ what) => (wide ? `, without #1101 ${what}` : '');
  const jumps = (/** @type {string} */ arm) => total(list(arm, 'jumps')) / list(arm, 'jumps').length;
  const wrong = [gap.mend - base > LIMITS.near && `${over('mend')} ms slower`,
    share > usual.long + LIMITS.long && `${share.toFixed(2)} per cent of its frames over 50 ms${
      than(usual.long.toFixed(2))}`,
    sum('mend', 'hang') > LIMITS.hang && `data-hang changed ${sum('mend', 'hang')} times`,
    most > usual.big + LIMITS.big && `${most} big restyles in a round${than(`${usual.big}`)}`,
    jumps('mend') > Math.max(jumps('without'), jumps('again')) && 'the label jumps more often'].filter(Boolean);
  const rule = over('with') < LIMITS.shown ? 'That is too little to tell what the :has rule does'
    : gap['no-rule'] - base <= LIMITS.near ? 'the :has rule carries it: without it the time is gone too'
    : `the :has rule is not all of it: without it still ${over('no-rule')} ms slower`;
  const how = wrong.length ? `the mend's arm: ${wrong.join('; ')}`
    : `the mend is ${over('mend')} ms over ${round1(base)}`;
  return say(wrong.length ? 'RED' : 'GREEN', `${how}. Without the mend ${over('with')} ms over. ${rule}`);
}

/** What the two windows say of the mend together (O1, 24 December): a red window stops it, the wide one too. A void
 * wide window doesn't, and never counts as a pass. @param {{ state: string }} phone @param {{ state: string }} wide */
export function decide(phone, wide) {
  const red = [phone.state === 'RED' && 'the phone', wide.state === 'RED' && '1024 px'].filter(Boolean);
  if (red.length) return `The mend: STOPPED, red at ${red.join(' and ')}`;
  if (phone.state !== 'GREEN') return 'The mend: NO ANSWER, the phone is void';
  return `The mend: HOLDS on the phone, ${wide.state === 'GREEN' ? 'and at 1024 px' : UNMEASURED}`;
}
