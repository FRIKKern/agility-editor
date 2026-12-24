// For a measurement, never merged. What the traced rounds of trace-scroll.mjs say. Nothing here needs a browser.
import { between, median, place } from './measure-scroll-read.mjs';

/** Written before the run. An arm's number is the median, over its rounds, of the ms of style in one pass.
 * rounds: for each arm. enough: so many must be usable, or the run is red.
 * more: #1101 must take at least so many ms more than without, or the run is red: there is nothing to explain.
 * gone: an arm that gives back at least this share of those ms has what makes the work taken out. some: a part. */
export const LIMITS = { rounds: 4, enough: 3, more: 150, gone: 0.75, some: 0.25 };
/** A restyle of at least so many elements is a big one: without #1101 a frame has some 6, with it some 250 at once. */
export const BIG = 50;
export const ARMS = ['without', 'with', 'no-watch', 'no-bar-watch', 'no-said-watch', 'no-size-watch', 'no-fit',
  'over-once'];
/** What it means when the work is gone in an arm. The first that has it speaks. @type {[string, string][]} */
const MEANS = [
  ['over-once', 'top-row.js:66 writes --over on the root each time. Mend: write it only when it is another value.'],
  ['no-bar-watch', 'the watcher of the bar (top-row.js:142) starts it. Mend there: see what it was told.'],
  ['no-said-watch', 'the watcher of the messages (top-row.js:145) starts it. Mend there: see what it was told.'],
  ['no-size-watch', 'the watcher of sizes (top-row.js:147) starts it. Mend there: see what it was told.'],
  ['no-watch', 'no watcher alone, but the three together. Mend `fit`: see what it writes.'],
  ['no-fit', '`fit` makes the work, whoever starts it, the scrolling too. Mend `fit`: see what it writes.'],
];
const ELSE = '`fit` only pays for it, and is not to be mended. The reasons under `with` name what makes the work.';

const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;
const SKIP = new Set(['frame', 'nodeId', 'invalidationSet', 'stackTrace', 'sampleTraceId', 'invalidatedSelectorId']);
const stack = (/** @type {any[] | undefined} */ list) => (list ?? []).slice(0, 5).map(place).join(' < ');

/** One of Chrome's reasons in words: every plain thing it tells, but for its own numbers, and who called.
 * @param {any} event */
export function reason({ name, args }) {
  const data = args?.data ?? args ?? {};
  const told = Object.entries(data).filter(([key, value]) => !SKIP.has(key) && value !== '' && value !== false
    && value !== null).map(([key, value]) => `${key}=${typeof value === 'object'
    ? JSON.stringify(value, (inner, one) => (SKIP.has(inner) ? undefined : one)) : value}`.slice(0, 160));
  const by = stack(data.stackTrace);
  return `${name}: ${told.join(', ') || 'nothing told'}${by ? `, by ${by}` : ''}`;
}

/** @typedef {{ elements: number, ms: number, by: string, fit: string, reasons: string[] }} Restyle */
/** Each big restyle of a pass: who asked, what had started `fit` if it was in there, and Chrome's reasons since the
 * restyle before. And how many there were of each kind of record.
 * @param {any[]} events @param {string} pass */
export function readWhy(events, pass) {
  const told = between(events, pass);
  if (!told) return { big: [], kinds: {}, restyles: 0 };
  /** @type {Record<string, number>} */ const kinds = {};
  const records = told.mine.filter(({ name, cat }) => /invalidat/i.test(name) || /invalidationTracking/.test(cat));
  for (const { name } of records) kinds[name] = (kinds[name] ?? 0) + 1;
  const marks = told.mine.filter(({ name, cat }) => /^fit (from|done)/.test(name) && /user_timing/.test(cat));
  const restyles = told.all.filter(({ name }) => name === 'UpdateLayoutTree' || name === 'RecalculateStyles');
  /** @type {Restyle[]} */ const big = [];
  let since = -Infinity;
  for (const { ts, dur, args } of restyles) {
    const end = ts + dur, elements = args?.elementCount ?? 0;
    if (elements >= BIG) {
      const last = marks.findLast((one) => one.ts <= ts)?.name ?? '';
      const own = records.filter((one) => one.ts > since && one.ts <= end && !/layout/i.test(one.name));
      big.push({ elements, ms: round1(dur / 1000), by: stack(args?.beginData?.stackTrace) || 'the frame itself',
        fit: last.startsWith('fit from ') ? last.slice(9) : '', reasons: [...new Set(own.map(reason))].slice(0, 40) });
    }
    since = end;
  }
  return { big, kinds, restyles: restyles.length };
}

/** The most first. @param {[string, number][]} pairs @param {number} most */
function tally(pairs, most) {
  /** @type {Record<string, { times: number, elements: number }>} */ const all = {};
  for (const [what, elements] of pairs) {
    all[what] ??= { times: 0, elements: 0 };
    all[what].times++;
    all[what].elements += elements;
  }
  const list = Object.entries(all).sort(([, a], [, b]) => b.times - a.times || b.elements - a.elements);
  return { of: list.length, list: list.slice(0, most) };
}

const mineOf = (/** @type {any[]} */ rounds, /** @type {string} */ arm) =>
  rounds.filter((one) => one.arm === arm && one.scrolled?.usable && one.scrolled.why);
const styleOf = (/** @type {any[]} */ rounds, /** @type {string} */ arm) =>
  median(mineOf(rounds, arm).map((one) => one.scrolled.trace.style));

/** One arm in plain lines. @param {any[]} rounds @param {string} arm */
export function tell(rounds, arm) {
  const mine = mineOf(rounds, arm), n = mine.length;
  /** @type {Restyle[]} */ const big = mine.flatMap((one) => one.scrolled.why.big);
  /** @type {Record<string, number>} */ const kinds = {}, writes = {};
  for (const { scrolled: { why } } of mine) {
    for (const [what, times] of Object.entries(why.kinds)) kinds[what] = (kinds[what] ?? 0) + Number(times);
    for (const [what, times] of Object.entries(why.writes)) writes[what] = (writes[what] ?? 0) + Number(times);
  }
  const elements = big.reduce((sum, one) => sum + one.elements, 0);
  const lines = [`${arm}: ${n} rounds, ${big.length} big restyles, ${elements} elements in them`];
  const part = (/** @type {string} */ title, /** @type {[string, number][]} */ pairs, /** @type {number} */ most) => {
    const { of, list } = tally(pairs, most);
    lines.push(`${title} (${of} kinds):`, ...(list.length ? list.map(([what, { times, elements: all }]) =>
      `  ${times} restyles, ${all} elements: ${what}`) : ['  none']));
  };
  part('WHAT HAD STARTED fit', big.map((one) => [one.fit || 'not in fit', one.elements]), 4);
  part('REASONS', big.flatMap((one) => one.reasons.map((why) => /** @type {[string, number]} */ ([why, one.elements]))),
    6);
  part('WHO ASKED', big.map((one) => [one.by, one.elements]), 3);
  const count = (/** @type {string} */ title, /** @type {(what: string) => boolean} */ is, most = 6) => {
    const list = Object.entries(writes).filter(([what]) => is(what)).sort(([, a], [, b]) => b - a);
    lines.push(`${title} (${list.length} kinds):`,
      ...list.slice(0, most).map(([what, times]) => `  ${times} times: ${what}`));
  };
  count('fit STARTED BY', (what) => what.startsWith('FIT '), 5);
  count('CHANGES TO THE PAGE', (what) => what.startsWith('CHANGED '));
  count('WRITTEN BY', (what) => !/^(FIT|CHANGED) /.test(what), 5);
  const seen = Object.entries(kinds).map(([what, times]) => `${what} ${times}`).join(', ');
  lines.push(`KINDS OF RECORD: ${seen || 'none'}`);
  // No control character, and no line longer than a screen or two.
  return lines.map((line) => line.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').slice(0, 420)).join('\n');
}

/** The table, what it means, and what makes the run red. @param {any[]} rounds */
export function verdict(rounds) {
  /** @type {string[]} */ const red = [];
  const base = styleOf(rounds, 'without'), more = styleOf(rounds, 'with') - base;
  const back = Object.fromEntries(ARMS.map((arm) => [arm, 1 - (styleOf(rounds, arm) - base) / more]));
  const lines = ['arm            rounds  style ms  restyled  frames  gives back'];
  for (const arm of ARMS) {
    const mine = mineOf(rounds, arm), mid = (/** @type {(one: any) => number} */ of) => median(mine.map(of));
    lines.push([arm.padEnd(13), String(mine.length).padStart(7), round1(styleOf(rounds, arm)).toFixed(1).padStart(8),
      String(mid((one) => one.scrolled.trace.restyled)).padStart(8),
      String(mid((one) => one.scrolled.frames)).padStart(6),
      (['without', 'with'].includes(arm) ? '-' : `${Math.round(back[arm] * 100)} %`).padStart(10)].join('  '));
    if (mine.length < LIMITS.enough) red.push(`${arm} has ${mine.length} usable rounds, not ${LIMITS.enough}`);
    else if (!mine.some((one) => Object.keys(one.scrolled.why.kinds).length)) red.push(`${arm} has no restyle record`);
  }
  const big = mineOf(rounds, 'with').flatMap((one) => one.scrolled.why.big);
  if (!big.some((one) => one.fit)) red.push('with #1101 no caller of fit is found at a big restyle');
  if (!big.some((one) => one.reasons.length)) red.push('with #1101 no big restyle has a reason');
  if (!(more >= LIMITS.more)) {
    red.push(`#1101 takes ${round1(more)} ms more style, not ${LIMITS.more}: nothing to explain`);
  }
  const gone = MEANS.find(([arm]) => back[arm] >= LIMITS.gone);
  const some = ARMS.slice(2).filter((arm) => back[arm] >= LIMITS.some && back[arm] < LIMITS.gone);
  lines.push('', red.length ? `RED: ${red.join('; ')}` : `MEANS: ${gone ? `gone in ${gone[0]}: ${gone[1]}` : ELSE}${
    some.length ? ` A part of it is gone in ${some.join(', ')}.` : ''}`);
  return { red, text: lines.join('\n') };
}
