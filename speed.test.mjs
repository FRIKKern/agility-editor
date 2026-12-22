import { ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startDevServer } from './dev.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { dropper } from '../test-support/drops.mjs';
// The work of one drawn move, from the first listener to the last or in the frame it waited for, on CI at normal speed.
// 37 blocks, one carried: 95 of 100 under 12 ms and none over 25, the first drawing apart. 107, five or a copy: 25, 40.
// That is what was measured and found good enough, with a little room for so few moves.
test('speed', { timeout: 420000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0); let pid, tab;
  t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); } });
  pid = await startTestChrome(t, port); tab = await openTab(port); const d = dropper(tab, server.url), bad = [];
  const r = (x) => Math.round(x * 10) / 10;
  for (const more of [30, 100]) for (const [who, chosen, modifiers] of [['one', ['blue'], 0], ['five', ['blue', 'note', 'last', 'x0', 'x1'], 0], ['a copy', ['blue'], 1]]) {
    const first = [], rest = [], [most, never] = more === 30 && who === 'one' ? [12, 25] : [25, 40];
    for (let round = 0; round < 6; round++) {
      await d.open(1440, 4600);
      await tab.evaluate(`(() => { const e = document.querySelector('bp-agility'), s = e.section;
        for (let i = 0; i < ${more}; i++) { s.blocks.push({ id: 'x' + i, type: 'paragraph', text: 'Boats and water. '.repeat(20) }); for (const [f, l, r] of [['wide', 5, 21], ['compact', 1, 9]]) s.layout.frames[f].places['x' + i] = { area: [11 + i, l, 12 + i, r] }; }
        e.section = s; window.ms = []; let t0;
        const c = document.querySelector('[data-slot=agility-canvas]'), raf = window.requestAnimationFrame.bind(window);
        c.addEventListener('pointermove', () => { t0 = performance.now(); }, true);
        window.addEventListener('pointermove', () => { window.ms.push(performance.now() - t0); });
        window.requestAnimationFrame = (run) => raf((at) => { const from = performance.now(); run(at); window.ms.push(performance.now() - from); }); })()`);
      const to = await d.block('title');
      const h = await d.carry('blue', { x: to.x + 40, y: to.y }, { chosen, modifiers });
      const ms = (await tab.evaluate('ms')).filter((x) => x > 0.3), top = ms.indexOf(Math.max(...ms)); // The first drawing is the largest step, early in the drag.
      if (top > 5) bad.push(`the largest was move ${top + 1}`);
      console.log('SPEED   in order', ms.map(r).join(' ')); first.push(ms[top]); rest.push(...ms.filter((_, i) => i !== top));
      await h.let(); await d.wait("document.querySelector('bp-agility').readOnly === false");
    }
    rest.sort((a, b) => a - b); const p95 = rest[Math.ceil(rest.length * 0.95) - 1], max = rest.at(-1);
    console.log('SPEED', more + 7, 'blocks,', who, '| first', first.map(r).join(' '), '| after:', rest.length, 'moves, median', r(rest[rest.length >> 1]), 'p95', r(p95), 'max', r(max), p95 <= most && max <= never ? 'ok' : `OVER ${most}/${never}`);
    if (rest.length < 20 || p95 > most || max > never) bad.push(`${more + 7} ${who}`);
  }
  ok(!bad.length, `over the bar: ${bad.join(', ')}`);
});
