// For a measurement, never merged. What the rounds of measure-scroll.mjs say. Nothing here needs a browser.

/** Written before the run. `gap` in the limits is a round's mean time from frame to frame, and an arm's number is the
 * median of its rounds. Each of the two passes is judged by itself, on all 40 rounds of each arm.
 * noise: the two arms without #1101 may differ by so much, or the pass is void.
 * slower: #1101 must be at least so much slower than without, or the pass is red: there is nothing to explain.
 * near: a part is shown to be the cause only if the page without it comes so near to `without`. Else it is a partial
 *   cause, and where it gives back no more than the noise, no part of the cause is shown.
 * rounds: planned for each arm. enough: so many must be usable, or the pass is void. */
export const LIMITS = { noise: 4, slower: 10, near: 4, rounds: 40, enough: 36 };
export const ARMS = ['without', 'again', 'with', 'no-listener', 'no-sticky'];
export const PASSES = ['scrolled', 'leaving'];
/** A frame that took longer than this is a stall, in ms. A pass with fewer frames than FEW tells nothing. Leaving
 * the top takes a set time, so there few frames are slow ones, and count. */
const LONG = 50, FEW = { scrolled: 6, leaving: 1 };
/** So much further than the page scrolled in that frame the label must move, in px, to have jumped. */
const JUMP = 4;

const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;
/** @param {number[]} list */
export function median(list) {
  const all = list.filter(Number.isFinite).sort((a, b) => a - b), half = all.length >> 1;
  return !all.length ? NaN : all.length % 2 ? all[half] : (all[half - 1] + all[half]) / 2;
}

/** One pass of one round, from its frames. @param {string} pass @param {number[][]} rows
 * @param {any[]} calls what the page's own code scrolled (press-recorder.mjs) */
export function readPass(pass, rows, calls = []) {
  // From the last frame that stood still.
  const first = rows.findIndex(([, , y], i) => i > 0 && y !== rows[i - 1][2]);
  const moved = first < 0 ? [] : rows.slice(first - 1);
  const gaps = moved.slice(1).map(([at], i) => at - moved[i][0]);
  /** @type {any[]} */ const jumps = [];
  let moves = 0;
  for (let i = 1; i < moved.length; i++) {
    const [, was, y0, label0, apply0, high0] = moved[i - 1], [, now, y, label, apply, high] = moved[i];
    const by = label - label0, applyBy = apply - apply0, most = Math.abs(y - y0) + JUMP;
    if (Math.abs(by) >= 1) moves++;
    if (Math.abs(by) <= most && Math.abs(applyBy) <= most) continue;
    jumps.push({ ms: now, label: round1(by), apply: round1(applyBy), y: [y0, y], panel: [high0, high],
      callers: calls.filter((call) => call.ms >= was && call.ms <= now).map((call) => `${call.call} ${call.from}`) });
  }
  const sum = gaps.reduce((all, gap) => all + gap, 0), usable = gaps.length >= FEW[pass];
  return { usable, frames: gaps.length, gap: gaps.length ? round1(sum / gaps.length) : null,
    long: gaps.filter((gap) => gap > LONG).length, y: [moved[0]?.[2], moved.at(-1)?.[2]],
    panel: [moved[0]?.[5], moved.at(-1)?.[5]], moves, jumps: jumps.length, jumped: jumps.slice(0, 4),
    scrolledBy: calls.filter((call) => call.ms >= moved[0]?.[1] && call.ms <= (moved.at(-1)?.[1] ?? 0)).length };
}

const KINDS = {
  style: ['UpdateLayoutTree', 'RecalculateStyles'], layout: ['Layout'],
  paint: ['PrePaint', 'Paint', 'Layerize', 'Commit', 'UpdateLayer', 'UpdateLayerTree', 'CompositeLayers'],
  script: ['FunctionCall', 'EvaluateScript', 'EventDispatch', 'FireAnimationFrame', 'TimerFire', 'RunMicrotasks',
    'v8.callFunction'],
};
const kindOf = (/** @type {string} */ name) => Object.keys(KINDS).find((kind) => KINDS[kind].includes(name));
export const place = (/** @type {any} */ { functionName, url, lineNumber } = {}) => (url
  ? `${functionName || 'unnamed'} ${url.split('/').at(-1).split('?')[0]}:${lineNumber}` : 'the recorder or the test');

/** What the page's thread did in one pass, between its two marks: every event, and those that took time.
 * @param {any[]} events @param {string} pass */
export function between(events, pass) {
  const mark = (/** @type {string} */ name) => events.find((one) => one.name === name
    && String(one.cat).includes('blink.user_timing'));
  const from = mark(`pass ${pass}`), to = mark(`end ${pass}`);
  if (!from || !to) return null;
  /** @type {any[]} */ const open = [], spans = [];
  const mine = events.filter((one) => one.pid === from.pid && one.tid === from.tid).sort((a, b) => a.ts - b.ts);
  for (const one of mine) {
    if (one.ph === 'X') spans.push({ ...one, dur: one.dur ?? 0 });
    else if (one.ph === 'B') open.push(one);
    else if (one.ph === 'E') {
      // An end without a name ends what began last.
      const at = open.findLastIndex(({ name }) => !one.name || name === one.name);
      if (at < 0) continue;
      const [was] = open.splice(at, 1);
      spans.push({ ...was, dur: one.ts - was.ts, args: { ...was.args, ...one.args } });
    }
  }
  const within = (/** @type {any} */ { ts }) => ts >= from.ts && ts <= to.ts;
  return { mine: mine.filter(within), all: spans.filter(within).sort((a, b) => a.ts - b.ts || b.dur - a.dur) };
}

/** Chrome's own account of one pass, between its two marks: ms by itself of style, layout, paint and script, how many
 * elements were restyled, and what was laid out or restyled in the middle of a script, by who asked for it.
 * @param {any[]} events @param {string} pass */
export function readTrace(events, pass) {
  const told = between(events, pass);
  if (!told) return null;
  const { all } = told;
  const ms = { style: 0, layout: 0, paint: 0, script: 0 };
  /** @type {Record<string, { times: number, ms: number }>} */ const callers = {};
  let restyled = 0, counted = 0, forced = 0, forcedMs = 0;
  /** @type {any[]} */ const within = [];
  for (const one of all) {
    while (within.length && within.at(-1).ts + within.at(-1).dur <= one.ts) within.pop();
    const kind = kindOf(one.name), outer = within.findLast(({ name }) => kindOf(name));
    if (kind) {
      ms[kind] += one.dur / 1000;
      if (outer) ms[kindOf(outer.name) ?? ''] -= one.dur / 1000;
    }
    if (kind === 'style' && one.args?.elementCount !== undefined) { restyled += one.args.elementCount; counted++; }
    const script = within.findLast(({ name }) => kindOf(name) === 'script');
    if (script && (kind === 'style' || kind === 'layout')) {
      const call = within.findLast(({ name }) => name === 'FunctionCall');
      const [top, next] = one.args?.beginData?.stackTrace ?? [];
      const who = `${kind}: ${top ? place(top) + (next ? ` < ${place(next)}` : '')
        : `in ${call ? place(call.args?.data) : script.name}`}`;
      callers[who] ??= { times: 0, ms: 0 };
      callers[who].times++;
      callers[who].ms += one.dur / 1000;
      forced++;
      forcedMs += one.dur / 1000;
    }
    within.push(one);
  }
  for (const kind of Object.keys(ms)) ms[kind] = round1(ms[kind]);
  const most = Object.entries(callers).sort(([, a], [, b]) => b.ms - a.ms).slice(0, 8)
    .map(([who, { times, ms: took }]) => ({ who, times, ms: round1(took) }));
  return { ...ms, restyled: counted ? restyled : null, forced, forcedMs: round1(forcedMs), callers: most };
}

/** What the numbers of a pass say, by the limits. @param {any[]} rounds the untraced ones @param {string} pass */
export function judge(rounds, pass) {
  const of = (/** @type {string} */ arm) => rounds.filter((one) => one.arm === arm && one[pass]?.usable)
    .map((one) => one[pass].gap);
  const few = ARMS.filter((arm) => of(arm).length < LIMITS.enough);
  const gap = Object.fromEntries(ARMS.map((arm) => [arm, median(of(arm))]));
  if (few.length) return { gap, says: `void: fewer than ${LIMITS.enough} usable rounds in ${few.join(', ')}` };
  const noise = Math.abs(gap.without - gap.again), base = (gap.without + gap.again) / 2, slower = gap.with - base;
  if (noise > LIMITS.noise) return { gap, says: `void: the two arms without it differ by ${round1(noise)} ms` };
  if (slower < LIMITS.slower) return { gap, says: `red: with it the page is ${round1(slower)} ms slower, not `
    + `${LIMITS.slower} or more, so no cause can be shown` };
  const parts = ['no-listener', 'no-sticky'].map((arm) => {
    const left = gap[arm] - base, back = gap.with - gap[arm];
    const what = left <= LIMITS.near ? 'cause shown' : back > LIMITS.noise ? 'a partial cause'
      : 'no part of the cause shown';
    return `${arm}: ${what} (${round1(left)} ms over without, gives back ${round1(back)} of ${round1(slower)})`;
  });
  return { gap, says: parts.join('; ') };
}

/** One short table: a line for each arm in each pass. Frame times come from the untraced rounds, Chrome's own times
 * and the forced layouts from the traced ones, whose tracing costs time of its own. @param {any[]} rounds */
export function table(rounds) {
  const head = ['pass', 'arm', 'rounds', 'gap ms', '>50 ms', 'style', 'layout', 'script', '| traced: style', 'layout',
    'paint', 'script', 'forced', 'restyled', '| label moves', 'jumps', 'scrollBy'];
  const lines = [head];
  for (const pass of PASSES) for (const arm of ARMS) {
    const mine = rounds.filter((one) => one.arm === arm && one[pass]?.usable);
    const plain = mine.filter((one) => !one.traced), traced = mine.filter((one) => one.traced && one[pass].trace);
    const sum = (/** @type {string} */ what) => plain.reduce((all, one) => all + one[pass][what], 0);
    const perFrame = (/** @type {any[]} */ list, /** @type {(one: any) => number} */ what) => {
      const got = median(list.map((one) => what(one[pass]) / one[pass].frames));
      return Number.isNaN(got) ? '-' : got.toFixed(got < 10 ? 1 : 0);
    };
    const each = (/** @type {string} */ what) => (plain.length ? (sum(what) / plain.length).toFixed(1) : '-');
    const gap = median(plain.map((one) => one[pass].gap));
    lines.push([pass, arm, `${plain.length}+${traced.length}`, Number.isNaN(gap) ? '-' : gap.toFixed(1),
      `${sum('frames') ? Math.round(100 * sum('long') / sum('frames')) : '-'} %`,
      ...['style', 'layout', 'script'].map((kind) => perFrame(plain, (one) => one.chrome[kind])),
      ...['style', 'layout', 'paint', 'script', 'forced', 'restyled'].map((kind, i) =>
        (i ? '' : '| ') + perFrame(traced, (one) => one.trace[kind] ?? NaN)),
      `| ${each('moves')}`, each('jumps'), each('scrolledBy')]);
  }
  const wide = head.map((_, i) => Math.max(...lines.map((line) => line[i].length)));
  return lines.map((line) => line.map((cell, i) => (i < 2 ? cell.padEnd(wide[i]) : cell.padStart(wide[i]))).join('  '))
    .join('\n');
}

/** Who asked most for a layout or a restyle in the middle of a script, over an arm's traced rounds.
 * @param {any[]} rounds @param {string} pass @param {string} arm */
export function askers(rounds, pass, arm) {
  /** @type {Record<string, { times: number, ms: number }>} */ const all = {};
  const mine = rounds.filter((one) => one.arm === arm && one[pass]?.usable && one[pass].trace);
  for (const one of mine) for (const { who, times, ms } of one[pass].trace.callers) {
    all[who] ??= { times: 0, ms: 0 };
    all[who].times += times;
    all[who].ms += ms;
  }
  return Object.entries(all).sort(([, a], [, b]) => b.ms - a.ms).slice(0, 3).map(([who, { times, ms }]) =>
    `${who}, ${round1(times / mine.length)} times and ${round1(ms / mine.length)} ms a round`);
}
