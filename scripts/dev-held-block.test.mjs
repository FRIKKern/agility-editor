// In Chrome with a mouse: a block that is carried is in the hand. In every frame of a drag it is as far from the
// pointer as when it was taken, over everything else on the page. Let go it flies to its place while the others slide;
// given up it flies home, and nothing is stored. With less motion asked for nothing slides. Near the window's edge the
// page scrolls. What a frame costs on a long page: scripts/dev-held-idle.test.mjs.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { AHEAD, carry, editor, node, openFree, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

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
        dashed: getComputedStyle(${node('b3')}).outlineStyle,
        line: (() => { const r = document.querySelector('[data-landing]')?.getBoundingClientRect();
          return r && { high: r.height, wide: ${width} === 390 ? r.left === 4 && r.right === 386
            : Math.abs(r.width - ${node('b3')}.getBoundingClientRect().width) < 1,
            seen: [r.top, r.bottom].every((y) => document.elementFromPoint(r.left + r.width / 2, y)
              ?.closest('[data-slot=agility-canvas]')) }; })() }; })()`);
      deepEqual([over.z > over.least, over.press, over.one, over.dashed, over.line],
        [true, 'none', 1, 'dashed', { high: 3, wide: true, seen: true }]);
      const frames = (await evaluate('stop()')).filter((/** @type {any} */ f) => f.held);
      ok(frames.length > 25, `${frames.length} frames`);
      const far = Math.max(...frames.map((/** @type {any} */ { held }) =>
        Math.hypot(held[0] - taken[0], held[1] - taken[1])));
      ok(far < 1.5, `never more than ${far} px from its place in the hand`);
      // Written down as they begin: on a slow machine they may be over before anybody asks.
      await evaluate(`(() => { window.moving = []; const { animate } = Element.prototype;
        Element.prototype.animate = function (keys, how) { if (keys[0].transform) moving.push(how.duration);
          return animate.call(this, keys, how); }; return true; })()`);
      await mouse('mouseReleased', to);
      const now = await until(order, (/** @type {string} */ next) => next !== was);
      ok(now.indexOf('b3') > now.indexOf('b4'), now);
      await until(() => evaluate(`document.querySelectorAll('[data-held]').length`), (n) => n === 0);
      const moving = await evaluate('moving');
      ok(moving.length > 2 && moving.every((/** @type {number} */ ms) => ms === 200),
        `it flies and the others slide, all in the same time: ${moving}`);
      equal(await evaluate(`document.querySelectorAll('[data-held]').length`), 0);
      await evaluate('new Promise((done) => setTimeout(() => done(true), 400))');
      equal(await evaluate(`[...document.querySelectorAll('bp-agility [data-block-id]')].filter((el) => el.style.outline
        || el.firstElementChild.style.visibility || el.getAnimations({ subtree: true }).length).length`), 0);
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

test('held near the lower edge the page scrolls until the block can be put last, and up again', OPTIONS, async (t) => {
  const me = await openPage(t), { evaluate, mouse, spot, paint, order } = me, from = await spot('b2');
  await carry(me, from, { x: from.x, y: 880 }, 12);
  // To the page's own end, and not to what stands under it.
  const end = await until(() => evaluate(`document.querySelector('[data-slot=agility-canvas]').getBoundingClientRect()
    .bottom <= 842 && scrollY`), Boolean);
  ok(end > 100, `it scrolled to ${end}`);
  const far = await evaluate(`(() => { const r = document.querySelector('[data-held] [data-block-id]').firstElementChild
    .getBoundingClientRect(); return r.top; })()`);
  ok(far > 600, `the block stays in the hand: ${far}`);
  await mouse('mouseMoved', { x: from.x, y: 400 }, 1);
  await paint();
  const still = await evaluate('scrollY');
  await evaluate('new Promise((done) => setTimeout(() => done(true), 200))');
  equal(await evaluate('scrollY'), still, 'in the middle it stands still');
  await mouse('mouseMoved', { x: from.x, y: 10 }, 1);
  await until(() => evaluate('scrollY'), (/** @type {number} */ y) => y < still - 100);
  const was = await order();
  await mouse('mouseMoved', { x: from.x, y: 500 }, 1);
  await paint();
  await mouse('mouseReleased', { x: from.x, y: 500 });
  await until(order, (/** @type {string} */ now) => now !== was);
});

for (const width of [1440, 390]) for (const way of [1, -1]) {
  test(`at ${width} px a picture carried ${way > 0 ? 'down' : 'up'} past what is out of sight has its line in sight`,
    OPTIONS, async (t) => {
      const { evaluate, mouse, paint, order } = await openPage(t, 14, width);
      const near = node(way > 0 ? 'b6' : 'b4'), picture = node('b5'), rect = 'getBoundingClientRect()';
      // Its edge in front is at the bars, so the text beside it is under them or outside the window.
      const from = await evaluate(`(() => { const r = ${picture}.${rect};
        scrollBy({ top: ${way > 0 ? 'r.bottom - innerHeight + 30' : 'r.top - 60'}, behavior: 'instant' });
        const now = ${picture}.${rect}, top = Math.max(now.top, 130), bottom = Math.min(now.bottom, innerHeight - 130);
        return { x: now.left + now.width / 2, y: (top + bottom) / 2 }; })()`);
      const down = await evaluate(`(() => { const r = ${near}.${rect}, p = ${picture}.${rect};
        return (r.top + r.bottom) / 2 - (${way} > 0 ? p.bottom : p.top) + ${3 * way}; })()`), was = await order();
      await mouse('mouseMoved', from);
      await mouse('mousePressed', from, 1);
      for (const part of [0.3, 0.7, 1]) {
        await mouse('mouseMoved', { x: from.x, y: from.y + down * part }, 1);
        await paint();
      }
      const line = await evaluate(`(() => { const all = [...document.querySelectorAll('[data-landing]')];
        const r = all[0]?.${rect}; return r && { n: all.length, top: r.top, bottom: r.bottom, high: innerHeight,
          clear: [r.top, r.bottom].every((y) => document.elementFromPoint(r.left + r.width / 2, y)
            ?.closest('[data-slot=agility-canvas]')) }; })()`);
      ok(line && line.n === 1 && line.top >= 0 && line.bottom <= line.high && line.clear, JSON.stringify(line));
      await mouse('mouseReleased', { x: from.x, y: from.y + down });
      const now = await until(order, (/** @type {string} */ next) => next !== was);
      equal(now.indexOf('b5') > now.indexOf(way > 0 ? 'b6' : 'b4'), way > 0, now);
    });
}

test('on a free grid scrolled sideways the frame lies over the hand on the block’s own edge, and follows', OPTIONS,
  async (t) => {
    const me = await openFree(t), { evaluate, mouse, spot, paint } = me, from = await spot('b3');
    const to = { x: from.x + 64, y: from.y - 4 }, near = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
      a.every((each, i) => Math.abs(each - b[i]) < 1);
    const area = () => evaluate(`${editor}.section.layout.frames.wide.places.b3.area.join()`), was = await area();
    await carry(me, from, to, 6);
    const first = await evaluate(AHEAD);
    await evaluate(`${editor}.scrollLeft += 40; true`);
    await paint();
    const next = await evaluate(AHEAD), { frame, canvas: [left, top] } = next;
    ok(Math.abs(first.canvas[0] - left - 40) < 1, `the page has gone sideways: ${first.canvas[0]}, ${left}`);
    for (const each of [first, next]) {
      const said = JSON.stringify(each);
      ok(near(each.frame, each.page), `it is where the one on the page is: ${said}`);
      ok(each.drawn.length && each.drawn.every((/** @type {string} */ one) => one === 'frame over hand'), said);
    }
    await mouse('mouseReleased', to);
    await until(area, (/** @type {string} */ now) => now !== was);
    await evaluate('new Promise((done) => setTimeout(() => done(true), 400))');
    const lies = await evaluate(`(() => { const r = ${node('b3')}.getBoundingClientRect(),
      c = document.querySelector('[data-slot=agility-canvas]').getBoundingClientRect();
      return [r.left - c.left, r.top - c.top, r.right - c.left, r.bottom - c.top]; })()`);
    const stood = frame.map((/** @type {number} */ each, /** @type {number} */ i) => each - (i % 2 ? top : left));
    ok(near(lies, stood), `the block lands in the frame: ${lies}, ${stood}`);
  });

// By reading, src/canvas/ghosts.js cuts the frame at the bars over the window, and a scrollbar is none of them.
test('on a free grid the frame of a place under the last row isn’t drawn over the editor’s scrollbar', {
  ...OPTIONS, todo: 'the frame over the hand is cut at the editor’s box, with its scrollbar in it' }, async (t) => {
  const me = await openFree(t), { evaluate } = me, from = await me.spot('b3');
  const high = await evaluate(`${node('b3')}.getBoundingClientRect().height`);
  await carry(me, from, { x: from.x, y: from.y + high }, 12);
  const { frame: [, top, , bottom], bar, onBar } = await evaluate(AHEAD);
  ok(top < bar && bottom > bar, `it stands across the scrollbar: ${[top, bar, bottom]}`);
  deepEqual(onBar, ['page', 'page']);
});
