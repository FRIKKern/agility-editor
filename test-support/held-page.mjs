// A long article, and a mouse that carries a block over it, for Chrome (scripts/dev-held-block.test.mjs and
// scripts/dev-held-film.test.mjs).
import { lookTab, query } from './look-tab.mjs';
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
  /** A place in the words of a block. @param {string} id */
  const spot = (id) => evaluate(`(() => { const r = ${node(id)}.firstElementChild.getBoundingClientRect();
    return { x: r.left + Math.min(60, r.width / 3), y: r.top + Math.min(r.height / 2, 14) }; })()`);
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
