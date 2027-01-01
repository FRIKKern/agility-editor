// The cases of the trial (drag.mjs), and what must hold in each.
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { looks } from './look.mjs';
import { KIT, READY, seed, stored, WORDS } from './page.mjs';

export const OUT = 'drag-trial-out', ON = '/?drag-across', FRAMED = '/trial-frame';
const OFF = '/', ESCAPE = '\uE00C', BACKSPACE = '\uE003', ORDER = Object.keys(WORDS);

const same = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a) === JSON.stringify(b);
const fileOf = (/** @type {string[]} */ ...parts) => parts.join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** @typedef {Awaited<ReturnType<typeof import('./webdriver.mjs').startBrowser>>} Browser */
/** What a press that gave no caret would hit now, and what has the focus. */
const WHERE = `const at = arguments[0], hit = document.elementFromPoint(at.x, at.y), on = document.activeElement;
  return { hit: hit?.outerHTML.slice(0, 200), on: on?.outerHTML.slice(0, 200), window: document.hasFocus() };`;

/** @param {Browser} browser @param {string} origin */
function onPage(browser, origin) {
  const page = (/** @type {string} */ call, /** @type {any[]} */ ...args) =>
    browser.run(`return trial.${call}(...arguments)`, ...args);
  const until = async (/** @type {() => Promise<any>} */ read, /** @type {string} */ what) => {
    for (const end = Date.now() + 10000; ;) {
      if (await read().catch(() => false)) return;
      if (Date.now() > end) throw new Error(`waited 10 s for ${what}`);
      await sleep(80);
    }
  };
  const spot = (/** @type {string[]} */ [id, word], last = false, text = WORDS[id]) => {
    const at = text.indexOf(word);
    if (at < 0) throw new Error(`“${word}” is not in ${id}`);
    return page('spot', id, last ? at + word.length - 1 : at, last);
  };
  const to = (/** @type {{ x: number, y: number }} */ { x, y }) =>
    ({ type: 'pointerMove', duration: 0, origin: 'viewport', x: Math.round(x), y: Math.round(y) });
  const down = { type: 'pointerDown', button: 0 }, up = { type: 'pointerUp', button: 0 };
  const pause = (/** @type {number} */ duration) => ({ type: 'pause', duration });
  return { page, until, spot, to, down, up, pause,
    /** The page as it was, and the text of `id` open by a click before `word`. */
    async open(/** @type {string} */ path, /** @type {string[]} */ at, /** @type {string} */ other) {
      await seed(origin);
      await browser.go(new URL(path, origin).href);
      await until(() => browser.run(READY), 'the page');
      await browser.run(KIT);
      await page('center', at[0], other);
      await sleep(150);
      await browser.mouse([to(await spot(at)), down, up]);
      await until(async () => { const now = await page('state'); return now.focus && now.id === at[0]; }, 'the caret')
        .catch(async ({ message }) => {
          await writeFile(`${OUT}/no-caret-${at[0]}-${Date.now()}.png`, await browser.shot());
          const had = { state: await page('state'), heard: (await page('log')).log, spot: await spot(at),
            ...await browser.run(WHERE, await spot(at)) };
          throw new Error(`${message}: ${JSON.stringify(had)}`);
        });
      await page('center', at[0], other);
      await sleep(700); // or the press that follows makes it a double click
      return page('state');
    } };
}

/** @param {Browser} browser @param {string} name @param {string} origin @param {import('./page.mjs').Case} one */
export async function drag(browser, name, origin, one) {
  const { page, open, spot, to, down, up, pause, until } = onPage(browser, origin);
  const { press, moves = 6, wait = 16 } = one;
  /** @type {string[]} */ const wrong = [];
  const must = (/** @type {any} */ well, /** @type {string} */ what) => { if (!well) wrong.push(what); };
  await open(one.out ? FRAMED : ON, press, (one.via ?? one.to)[0]);
  const at = WORDS[press[0]].indexOf(press[1]), words = { ...WORDS };
  if (one.type) words[press[0]] = words[press[0]].slice(0, at) + one.type + words[press[0]].slice(at);
  const ids = [press[0], one.to[0]], up1 = ORDER.indexOf(ids[1]) < ORDER.indexOf(ids[0]);
  const keys = async (/** @type {string[]} */ ...each) => {
    if (one.out) await browser.frame(0);
    await browser.keys(each);
    if (one.out) await browser.frame(null);
  };
  if (one.type) await keys(...one.type);
  if (one.roll) {
    await page('lengthen');
    await page('center', press[0], one.to[0]);
    await sleep(150);
  }
  const from = await spot(press, false, words[press[0]]), end = await spot(one.to, !up1);
  const via = one.via && await spot(one.via, true);
  if (one.out) end.x = end.width + 60;
  must(!one.row || from.row === one.row, `pressed in row ${from.row}`);
  must(from.seen && end.seen, 'a place was not in sight');
  const by = one.roll ? Math.round(end.y - (await spot([one.roll, WORDS[one.roll].split(' ')[0]])).y) : 0;
  end.y -= by;
  // The picture to compare with is of the page where it will stand.
  // Firefox counts the scroll in parts of a pixel.
  const rolled = by && await page('scroll', by);
  must(Math.abs(rolled - by) < 1, `the page scrolled ${rolled} px, not ${by}`);
  const before = await browser.shot();
  if (by) await page('scroll', -by);
  await page('log');
  const start = words[press[0]].indexOf(press[1]), path = [];
  for (const [a, b] of via ? [[from, via], [via, end]] : [[from, end]]) for (let i = 1; i <= moves; i++) {
    path.push(to({ x: a.x + (b.x - a.x) * i / moves, y: a.y + (b.y - a.y) * i / moves }), ...wait ? [pause(wait)] : []);
  }
  await browser.mouse([to(from), down]);
  await browser.mouse(path);
  if (by) await page('scroll', by);
  await sleep(150);
  const mid = await page('state'), points = await page('points'), during = await browser.shot();
  const picture = fileOf(name, one.name, 'mid') + '.png';
  await writeFile(`${OUT}/${picture}`, during);
  await browser.mouse([up]);
  await sleep(150);
  const after = await page('state');
  await writeFile(`${OUT}/${fileOf(name, one.name, 'after')}.png`, await browser.shot());
  const { log, times } = await page('log');

  const place = one.out ? end.lineEnd : words[ids[1]].indexOf(one.to[1]) + (up1 ? 0 : one.to[1].length);
  const [first, last] = up1 ? [ids[1], ids[0]] : ids;
  /** @type {[string, number, number][]} */
  const want = one.via ? [] : ORDER.slice(ORDER.indexOf(first), ORDER.indexOf(last) + 1).map((id) =>
    [id, id === first ? (up1 ? place : start) : 0, id === last ? (up1 ? start : place) : words[id].length]);
  must(same(mid.across, want), `selected during ${JSON.stringify(mid.across)}, not ${JSON.stringify(want)}`);
  must(same(after.across, want), `selected after ${JSON.stringify(after.across)}, not ${JSON.stringify(want)}`);
  if (one.via) {
    must(mid.from === start && mid.to === place, `back in the box: ${mid.from}–${mid.to}, not ${start}–${place}`);
    must(after.from === start && after.to === place && after.own, `let go: ${after.from}–${after.to}`);
  } else must(!mid.own && !after.own, 'the browser’s own selection shows too');
  // From the button down to the first up. Nothing but moves with the button down may come between.
  const typeIs = (/** @type {string} */ type) => (/** @type {any} */ each) => each.type === type;
  const held = log.slice(log.findLastIndex(typeIs('pointerdown'))), let1 = held.findIndex(typeIs('pointerup'));
  // A button let go outside a frame may not be heard in it. Then the selection must stand all the same.
  const unheard = one.out && let1 < 0, moved = held.slice(1, unheard ? undefined : Math.max(let1, 1));
  const stop = moved.at(-1), pressed = (/** @type {any} */ each) => each.type === 'pointermove' && each.buttons === 1;
  must((unheard || let1 > 1) && stop && moved.every(pressed) && Math.hypot(stop.x - end.x, stop.y - end.y) < 2,
    `the pointer was lost: ${JSON.stringify(held.slice(-3))}`);
  const look = looks(before, during, points, one.via ? [[ids[0], start, place]] : want);
  must(!look.wrong, look.wrong);
  must(mid.words === words[ids[0]] && after.words === words[ids[0]], 'the box has other words');
  // A key that deletes, and then out of it all: the page must hold every letter.
  if (!one.via) {
    await keys(BACKSPACE);
    const key = await page('state');
    must(key.words === words[ids[0]] && same(key.across, want), 'Backspace changed something');
    await keys(ESCAPE);
    const caret = await page('state');
    must(!caret.across.length && caret.focus && caret.from === start && caret.to === start, 'Escape gave no caret');
  }
  await keys(ESCAPE);
  await until(async () => (await page('state')).id === null, 'the text to close')
    .catch(({ message }) => must(0, message));
  await until(async () => same(await stored(origin), words), 'the words to be saved')
    .catch(async () => must(0, `the page holds other words: ${JSON.stringify(await stored(origin))}`));
  times.sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
  return { wrong, picture, selected: mid.across, want, back: one.via && [mid.from, mid.to], moves: moved.length, look,
    upHeard: !unheard, scrolled: rolled,
    // As on main: where a browser can't fit the box to its words, its last row is cut, and that isn't the drag's.
    boxFitsWords: after.whole,
    ms: times.length ? { middle: Math.round(times[times.length >> 1]), most: Math.round(times.at(-1)) } : null };
}

/** A click, a drag in one line, a double click, and a drag out as it is today. What each leaves, with and without.
 * @param {Browser} browser @param {string} name @param {string} origin */
export async function plain(browser, name, origin) {
  const { page, open, spot, to, down, up, pause } = onPage(browser, origin);
  /** @type {any[]} */ const all = [];
  for (const path of [ON, OFF]) {
    const { from, to: till } = await open(path, ['one', 'come'], 'two'), got = { click: [from, till] };
    const read = async () => { await sleep(120); const now = await page('state');
      return [now.from, now.to, ...now.across.length ? ['across'] : []]; };
    await browser.mouse([to(await spot(['one', 'every'])), down, up]);
    const again = await read(), a = await spot(['one', 'them']), b = await spot(['one', 'every'], true);
    await sleep(600); // or the next press makes it a double click
    await browser.mouse([to(a), down, to({ x: (a.x + b.x) / 2, y: a.y }), pause(16), to(b), pause(16), up]);
    const line = await read();
    await sleep(600);
    await browser.mouse([to(a), down, up, down, up]);
    const double = await read();
    await sleep(600);
    /** @type {any} */ let today;
    if (path === OFF) {
      // A press on letters that are marked would pick them up.
      await browser.mouse([to(await spot(['one', 'years'])), down, up]);
      await sleep(600);
      await browser.mouse([to(a), down, to(b), to(await spot(['two', 'nine'], true)), pause(50)]);
      today = await read();
      await writeFile(`${OUT}/${fileOf(name, 'switch off drag out')}.png`, await browser.shot());
      await browser.mouse([up]);
    }
    all.push({ ...got, again, line, double, today });
  }
  const [on, off] = all, { today } = off, text = WORDS.one, at = (/** @type {string} */ word) => text.indexOf(word);
  delete off.today;
  const want = { click: [at('come'), at('come')], again: [at('every'), at('every')],
    line: [at('them'), at('every') + 5] };
  const wrong = same(on, off) ? [] : ['it differs with the switch on'];
  for (const [key, value] of Object.entries(want)) {
    if (!same(on[key], value)) wrong.push(`${key}: ${on[key]}, not ${value}`);
  }
  await open(OFF, ['last', 'doors'], 'three');
  await browser.keys([ESCAPE]);
  await page('center', 'long', 'two');
  await page('native', 'long', WORDS.long.indexOf('harbour'), 'two', WORDS.two.indexOf('nine') + 4);
  await sleep(150);
  await writeFile(`${OUT}/${fileOf(name, 'the browsers own for comparison')}.png`, await browser.shot());
  return { wrong, on, off, today };
}
