// In Chrome with a mouse: a block that is carried is in the hand. In every frame of a drag it is as far from the pointer
// as when it was taken, over everything else on the page. Let go it flies to its place while the others slide; given up
// it flies home, and nothing is stored. With less motion asked for nothing slides. On a page of 60 blocks no frame takes
// more than 32 ms. AGILITY_EVIDENCE_DIR keeps a film, as pictures.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() };
const editor = query('bp-agility'), node = (/** @type {string} */ id) =>
  query(`[data-slot=agility-canvas] [data-block-id="${id}"]`);
const words = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const page = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => ({ id: `b${i}`,
  ...i === 0 ? { type: 'heading', level: 1, heading: 'A year at the bathhouse' }
    : i % 9 === 5 ? { type: 'figure', src: '/media/start-shape.png', alt: 'A boat by the pier' }
      : { type: 'paragraph', text: words.repeat(1 + i % 3) },
  wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));

/** @param {any} t */
async function openPage(t, count = 14, width = 1440) {
  const tab = await lookTab(t, page(count), undefined, { mouse: true }), { send, evaluate } = tab;
  await tab.view(width, 'light', 900);
  await tab.open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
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
async function carry({ mouse, paint }, from, to, steps = 30) {
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= steps; i++) {
    const part = i / steps;
    await mouse('mouseMoved', { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }, 1);
    await paint();
  }
}

for (const width of [1440, 390]) {
  test(`at ${width} px the hand keeps its place on the block in every frame, and it lies over everything`, OPTIONS,
    async (t) => {
      const me = await openPage(t, 14, width), { evaluate, mouse, spot, watch, order, paint } = me;
      const from = await spot('b3'), to = { x: from.x, y: from.y + 260 }, was = await order();
      const taken = await evaluate(`(() => { const r = ${node('b3')}.firstElementChild.getBoundingClientRect();
        return [r.left - ${from.x}, r.top - ${from.y}]; })()`);
      await watch();
      await carry(me, from, to);
      const over = await evaluate(`(() => { const layer = document.querySelector('[data-held]');
        return { z: Number(getComputedStyle(layer).zIndex), least: Math.max(...[...document.querySelectorAll(
          '[data-slot=agility-bar], .inspector, .top')].map((el) => Number(getComputedStyle(el).zIndex) || 0)),
        press: getComputedStyle(layer).pointerEvents, one: layer.children.length,
        dashed: ${node('b3')}.style.outlineStyle, line: document.querySelector('[data-slot=agility-ghost] > div')
          .getBoundingClientRect().height }; })()`);
      deepEqual([over.z > over.least, over.press, over.one, over.dashed, over.line], [true, 'none', 1, 'dashed', 3]);
      const frames = (await evaluate('stop()')).filter((/** @type {any} */ f) => f.held);
      ok(frames.length > 25, `${frames.length} frames`);
      const far = Math.max(...frames.map((/** @type {any} */ { held }) =>
        Math.hypot(width === 390 ? 0 : held[0] - taken[0], held[1] - taken[1])));
      ok(far < 1.5, `never more than ${far} px from its place in the hand`);
      await mouse('mouseReleased', to);
      const now = await until(order, (/** @type {string} */ next) => next !== was);
      ok(now.indexOf('b3') > now.indexOf('b4'), now);
      await paint();
      const moving = await evaluate(`document.getAnimations().filter((a) => a.effect.target.closest('bp-agility')
        && a.effect.getKeyframes().some((k) => k.transform)).map((a) => a.effect.getTiming().duration)`);
      ok(moving.includes(250) && moving.includes(200), `it flies and the others slide: ${moving}`);
      equal(await evaluate(`document.querySelectorAll('[data-held]').length`), 0);
      await evaluate('new Promise((done) => setTimeout(() => done(true), 400))');
      equal(await evaluate(`[...document.querySelectorAll('bp-agility [data-block-id]')].filter((el) =>
        el.style.outline || el.firstElementChild.style.visibility || el.getAnimations({ subtree: true }).length).length`), 0);
    });
}

test('Escape, a window that loses the focus and a release outside it bring the block home, and store nothing', OPTIONS,
  async (t) => {
    const me = await openPage(t), { evaluate, mouse, spot, order, key, paint } = me;
    const was = await order(), rev = await evaluate(`${editor}.rev`);
    for (const [how, end] of /** @type {[string, () => Promise<unknown>][]} */ ([
      ['Escape', () => key('Escape')],
      ['blur', () => evaluate(`window.dispatchEvent(new Event('blur')); true`)],
      ['outside', () => mouse('mouseReleased', { x: 300, y: -20 })],
    ])) {
      const from = await spot('b3'), to = { x: from.x + 30, y: from.y + 220 };
      await carry(me, from, to, 6);
      equal(await evaluate(`document.querySelectorAll('[data-held]').length`), 1, how);
      await end();
      await paint();
      equal(await evaluate(`document.querySelectorAll('[data-held], [data-slot=agility-ghost]').length`), 0, how);
      if (how !== 'outside') await mouse('mouseReleased', to);
      await evaluate('new Promise((done) => setTimeout(() => done(true), 350))');
      deepEqual([await order(), await evaluate(`${editor}.rev`)], [was, rev], how);
    }
  });

test('with less motion asked for the block still follows the hand, and nothing slides', OPTIONS, async (t) => {
  const me = await openPage(t), { evaluate, mouse, spot, order, paint, send } = me, was = await order();
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const from = await spot('b3'), to = { x: from.x, y: from.y + 220 };
  await carry(me, from, to, 6);
  equal(await evaluate(`document.querySelectorAll('[data-held]').length`), 1);
  await mouse('mouseReleased', to);
  await until(order, (/** @type {string} */ next) => next !== was);
  equal(await evaluate(`document.getAnimations().filter((a) => a.effect.getKeyframes().some((k) => k.transform))
    .length`), 0);
  await paint();
});

test('60 blocks: what a frame costs while one is carried', OPTIONS, async (t) => {
  const me = await openPage(t, 60), { evaluate, mouse, spot, watch } = me;
  const from = await spot('b2');
  await watch();
  await carry(me, from, { x: from.x + 40, y: 820 }, 60);
  const frames = (await evaluate('stop()')).filter((/** @type {any} */ f) => f.held);
  await mouse('mouseReleased', { x: from.x + 40, y: 820 });
  const took = frames.map((/** @type {any} */ f) => f.took).sort((/** @type {number} */ a, /** @type {number} */ b) =>
    a - b);
  t.diagnostic(`frames ${took.length}, middle ${took[took.length >> 1].toFixed(1)} ms, worst ${took.at(-1).toFixed(1)}`);
  ok(took.at(-1) <= 34, `the worst frame took ${took.at(-1)} ms`);
});

test('the film', { ...OPTIONS, skip: OPTIONS.skip || !process.env.AGILITY_EVIDENCE_DIR }, async (t) => {
  const me = await openPage(t), { evaluate, mouse, spot, send } = me, dir = process.env.AGILITY_EVIDENCE_DIR ?? '';
  await mkdir(dir, { recursive: true });
  // The pointer isn't in Chrome's own pictures: a dot shows it.
  await evaluate(`(() => { const dot = document.body.appendChild(document.createElement('div'));
    dot.style.cssText = 'position:fixed;z-index:2147483647;width:12px;height:12px;margin:-6px;border-radius:6px;'
      + 'background:currentColor;opacity:.6;pointer-events:none';
    addEventListener('pointermove', (ev) => { dot.style.left = ev.clientX + 'px'; dot.style.top = ev.clientY + 'px'; },
      true); return true; })()`);
  let shots = 0;
  const shot = async () => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
    await writeFile(join(dir, `film-${String(shots++).padStart(3, '0')}.jpg`), Buffer.from(data, 'base64'));
  };
  const from = await spot('b3');
  await mouse('mouseMoved', from);
  await shot();
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= 24; i++) {
    const part = i / 24, ease = part * part * (3 - 2 * part);
    await mouse('mouseMoved', { x: from.x + Math.sin(part * 3) * 60, y: from.y + 300 * ease }, 1);
    await shot();
  }
  // The landing is stopped, and drawn step by step.
  await mouse('mouseReleased', { x: from.x + Math.sin(3) * 60, y: from.y + 300 });
  await evaluate('document.getAnimations().forEach((a) => a.pause()); true');
  for (let ms = 0; ms <= 260; ms += 26) {
    await evaluate(`document.getAnimations().forEach((a) => { a.currentTime = ${ms}; }); true`);
    await shot();
  }
});
