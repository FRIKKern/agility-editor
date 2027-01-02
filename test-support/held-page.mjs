// A long article, and a mouse that carries a block over it, for Chrome (scripts/dev-held-block.test.mjs and
// scripts/dev-held-film.test.mjs).
import { deepEqual, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lookTab, query, until } from './look-tab.mjs';
import { openPage as openList } from './mark-page.mjs';
import { findChrome } from '../scripts/lib/chrome.mjs';

export const OPTIONS = { timeout: 180000, skip: !findChrome() };
export const editor = query('bp-agility');
export const node = (/** @type {string} */ id) =>
  query(`[data-slot=agility-canvas] [data-block-id="${id}"]`);
const words = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const page = (/** @type {number} */ count, /** @type {string[]} */ texts,
  /** @type {number[]} */ [from, to]) => Array.from({ length: count }, (_, i) => ({ id: `b${i}`,
  ...i === 0 ? { type: 'heading', level: 1, heading: 'A year at the bathhouse' }
    : i % 9 === 5 ? { type: 'figure', src: '/media/start-shape.png', alt: 'A boat by the pier' }
      : { type: 'paragraph', text: texts[i] ?? words.repeat(1 + i % 3) },
  wide: [i + 1, from, i + 2, to], compact: [i + 1, 1, i + 2, 9] }));

/** A place in the words of a block. @param {string} id */
const spotOf = (id) => `(() => { const r = ${node(id)}.firstElementChild.getBoundingClientRect();
  return { x: r.left + Math.min(60, r.width / 3), y: r.top + Math.min(r.height / 2, 14) }; })()`;

/** @param {any} t @param {string[]} [texts] the words of each block, where they are to be others
 * @param {number[]} [columns] the ones the page stands in on a wide window */
export async function openPage(t, count = 14, width = 1440, theme = 'light', texts = [], columns = [5, 21]) {
  const tab = await lookTab(t, page(count, texts, columns), undefined, { mouse: true }), { send, evaluate } = tab;
  await tab.view(width, theme, 900);
  await tab.open('/', `${editor}?.readOnly === false && !!${editor}.section`, theme);
  await evaluate(`Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
    .then(() => document.fonts.ready).then(() => true)`);
  const paint = () => evaluate('new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))'
    + '.then(() => true)');
  const mouse = (/** @type {string} */ type, /** @type {any} */ at, buttons = 0) =>
    send('Input.dispatchMouseEvent', { type, ...at, buttons, ...(type === 'mouseMoved'
      ? { button: buttons ? 'left' : 'none' } : { button: 'left', clickCount: 1 }) });
  const spot = (/** @type {string} */ id) => evaluate(spotOf(id));
  /** Writes down, for each frame, the pointer, where the picture is and how long the frame took. */
  const watch = () => evaluate(`(() => { window.frames = []; let last = 0, at = null, on = true;
    // What the page itself does with each event, in ms: from the first listener to the last.
    window.cost = { pointerdown: [], pointermove: [] };
    for (const type of Object.keys(cost)) { let from = 0;
      addEventListener(type, () => { from = performance.now(); }, true);
      addEventListener(type, () => { cost[type].push(Math.round(performance.now() - from)); }); }
    // What a slow frame was spent on, in ms: which of the page's own functions, and its style and layout.
    window.slow = [];
    if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { const end = e.startTime + e.duration, n = Math.round;
        slow.push({ at: n(e.startTime), ms: n(e.duration),
          layout: e.styleAndLayoutStart && n(end - e.styleAndLayoutStart),
          did: e.scripts.map((s) => [n(s.duration), n(s.forcedStyleAndLayoutDuration), s.invoker,
            s.sourceURL.split('/').pop(), s.sourceFunctionName].join(' ')) }); } })
      .observe({ type: 'long-animation-frame' });
    addEventListener('pointermove', (ev) => { at = { x: ev.clientX, y: ev.clientY }; }, true);
    const look = (now) => { const held = document.querySelector('[data-held] [data-block-id]');
      const r = held?.firstElementChild.getBoundingClientRect();
      window.frames.push({ now: Math.round(now), took: last ? now - last : 0, at,
        held: r ? [r.left - at.x, r.top - at.y] : null }); last = now;
      if (on) requestAnimationFrame(look); };
    requestAnimationFrame(look); window.stop = () => { on = false; return window.frames; }; return true; })()`);
  const order = () => evaluate(`${editor}.section.blocks.map((b) => b.id).join()`);
  return { ...tab, paint, mouse, spot, watch, order };
}

/** Along a path, one step for each frame. @param {any} me @param {any} from @param {any} to */
export async function carry({ mouse, paint }, from, to, steps = 30) {
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= steps; i++) {
    const part = i / steps;
    await mouse('mouseMoved', { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }, 1);
    await paint();
  }
}

/** How Chrome was started, as the system says it, and not as it was asked for. @param {number} pid */
function startedWith(pid) {
  try {
    const line = execFileSync('ps', ['-ww', '-o', 'command=', '-p', `${pid}`], { encoding: 'utf8' });
    return line.includes('--hide-scrollbars') ? 'with its scrollbars hidden' : 'with scrollbars';
  } catch (error) { return `in a way that can't be read (${error.message})`; }
}

/** The editor reaches as far down as the window lets it (src/chrome/writing-page.css), its scrollbar with it. A place
 * under the last row begins right below the canvas and is as tall as the block. So the window is made lower, until the
 * middle of the scrollbar is 0.7 of a block below the canvas, inside that place. @param {any} tab */
async function barBelow({ evaluate, view }) {
  const measure = () => evaluate(`(() => { const host = ${editor}, box = (el) => el.getBoundingClientRect();
    return { end: box(document.querySelector('[data-slot=agility-canvas]')).bottom, high: box(${node('b3')}).height,
      bar: box(host).bottom - (host.offsetHeight - host.clientHeight) / 2, window: innerHeight }; })()`);
  const was = await measure(), at = was.end + 0.7 * was.high;
  await view(620, 'light', Math.round(was.window - was.bar + at));
  await until(measure, (/** @type {any} */ now) => Math.abs(now?.bar - at) < 2 && now.end === was.end);
}

/** A free grid that is wider than the editor, scrolled sideways in it, over a scrollbar that takes room. Chrome is
 * otherwise started without scrollbars (scripts/lib/chrome.mjs), so here they are asked for. One that doesn't come is a
 * fault, and that says what was measured: of the editor, and of a box that always has a bar where Chrome draws any.
 * The last two blocks, b2 and b3, stand side by side. @param {any} t */
export async function openFree(t) {
  const list = [[1, 3, 2, 15], [2, 3, 3, 15], [3, 3, 4, 10], [3, 12, 4, 20]].map((wide, i) => (
    { id: `b${i}`, type: 'paragraph', text: words, wide, compact: [i + 1, 1, i + 2, 9] }));
  const tab = await openList(t, list, 620, (/** @type {any} */ section) => { section.layout.article = false; }, true);
  const { evaluate, paint, pid } = tab;
  await evaluate(`(() => { const look = document.createElement('style');
    look.textContent = 'bp-agility::-webkit-scrollbar { height: 15px }';
    document.head.append(look); ${editor}.frame = 'wide'; return true; })()`);
  await until(() => evaluate(`(({ scrollWidth, clientWidth, offsetHeight, clientHeight }) =>
    [scrollWidth - clientWidth, offsetHeight - clientHeight])(${editor})`),
  (/** @type {number[] | undefined} */ room) => room?.[0] > 100 && room[1] >= 10).catch(async (error) => {
    const is = await evaluate(`(() => { const host = ${editor}, probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;width:100px;height:100px;overflow:scroll';
      document.body.append(probe);
      const own = (el) => [el.offsetHeight, el.clientHeight, el.offsetWidth, el.clientWidth, el.scrollWidth];
      const out = { sizes: 'offsetHeight, clientHeight, offsetWidth, clientWidth, scrollWidth', editor: own(host),
        probe: own(probe), overflow: host.style.overflowX, computed: getComputedStyle(host).overflowX,
        frame: host.frame, window: [innerWidth, innerHeight], dots: devicePixelRatio,
        browser: navigator.userAgent };
      probe.remove();
      return out; })()`).catch((/** @type {Error} */ why) => why.message);
    throw new Error(`the editor has no scrollbar that takes room. Chrome was started ${startedWith(pid)}. ${
      JSON.stringify(is)}`, { cause: error });
  });
  await barBelow(tab);
  await evaluate(`${editor}.scrollLeft = 60; true`);
  await paint();
  return { ...tab, spot: (/** @type {string} */ id) => evaluate(spotOf(id)) };
}

/** The frame over the hand, in the window: its box, that of the frame on the page and that of the canvas. `drawn`: what
 * is drawn on top at each edge of it that is inside the hand, and what is next. `bar`: how far down the middle of the
 * editor's scrollbar is, and `onBar`: whether the frame is drawn on top of that at each of its sides, as it is cut
 * (`now`) and as it was before the scrollbar was minded (`before`). That cut is the app's own too: `frameAbove`
 * (src/canvas/ghosts.js) minds the scrollbar only of an editor whose overflow is 'auto'. With 'scroll' the same bar is
 * there, and the cut is by the window's bars alone. It is asked and measured at once, before anything is drawn. */
export const AHEAD = `(async () => { const { frameAbove } = await import('/src/canvas/ghosts.js');
  const at = (find) => document.querySelector(find), host = ${editor};
  const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const ahead = at('[data-ahead]'), held = at('[data-held]'), [l, t, r, b] = box(ahead), x = (l + r) / 2;
  const hand = box(at('[data-held] [data-block-id]')), y = (t + b) / 2;
  const bar = box(host)[3] - (host.offsetHeight - host.clientHeight) / 2;
  const cuts = { now: ahead.style.clipPath }, { overflowX } = host.style;
  host.style.overflowX = 'scroll';
  frameAbove({ previews: [{ ghost: at('[data-slot=agility-ghost]') }], hold: { above: ahead.parentElement } }, true);
  cuts.before = ahead.style.clipPath;
  host.style.overflowX = overflowX;
  // What a press would meet is what is drawn there. What is cut away meets none.
  held.inert = false;
  held.style.pointerEvents = ahead.style.pointerEvents = 'auto';
  const met = ([x, y]) => document.elementsFromPoint(x, y).map((el) => el === ahead ? 'frame'
    : held.contains(el) ? 'hand' : 'page');
  const drawn = [[x, t + 1], [x, b - 1], [l + 1, y], [r - 1, y]].filter(([x, y]) => x > hand[0] && x < hand[2]
    && y > hand[1] && y < hand[3]).map((place) => met(place).slice(0, 2).join(' over '));
  const sides = (cut) => { ahead.style.clipPath = cut;
    return [l + 1, r - 1].map((x) => met([x, bar])[0] === 'frame'); };
  const onBar = { now: sides(cuts.now), before: sides(cuts.before) };
  ahead.style.clipPath = cuts.now;
  held.inert = true;
  held.style.pointerEvents = 'none';
  ahead.style.pointerEvents = '';
  return { frame: [l, t, r, b], page: box(at('[data-slot=agility-ghost]')), drawn, bar, onBar,
    cuts, overflowX, window: innerHeight, canvas: box(at('[data-slot=agility-canvas]')) }; })()`;

/** The hand goes to `at`, where the frame stands across the editor's scrollbar: it isn't drawn over that. First the cut
 * from before must fail in the same measure, or that measure says nothing. @param {any} me
 * @param {{ x: number, y: number }} at */
export async function endsAboveBar({ mouse, paint, evaluate }, at) {
  await mouse('mouseMoved', at, 1);
  await paint();
  const seen = await evaluate(AHEAD), { frame: [, top, , bottom], bar, onBar, overflowX } = seen;
  const said = JSON.stringify(seen);
  ok(overflowX === 'auto' && top < bar && bottom > bar, `the frame stands across the scrollbar: ${said}`);
  deepEqual(onBar.before, [true, true], `cut as before the mend, both its sides are over the scrollbar: ${said}`);
  deepEqual(onBar.now, [false, false], `it isn't drawn over the scrollbar: ${said}`);
}
