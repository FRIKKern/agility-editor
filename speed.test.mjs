import { test } from 'node:test';
import { startDevServer } from './dev.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { dropper } from '../test-support/drops.mjs';
// Work in one pointer move, listener to listener, and the longest frame callback: 37 and 107 blocks, one, five, a copy.
test('speed', { timeout: 280000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0); let pid, tab;
  t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); } });
  pid = await startTestChrome(t, port); tab = await openTab(port); const d = dropper(tab, server.url);
  for (const more of [30, 100]) for (const [who, chosen, modifiers] of [['one', ['blue'], 0], ['five', ['blue', 'note', 'last', 'x0', 'x1'], 0], ['a copy', ['blue'], 1]]) {
    const first = [], rest = [];
    for (let round = 0; round < 3; round++) {
      await d.open(1440, 4600);
      await tab.evaluate(`(() => { const e = document.querySelector('bp-agility'), s = e.section;
        for (let i = 0; i < ${more}; i++) { s.blocks.push({ id: 'x' + i, type: 'paragraph', text: 'Boats and water. '.repeat(20) }); for (const [f, l, r] of [['wide', 5, 21], ['compact', 1, 9]]) s.layout.frames[f].places['x' + i] = { area: [11 + i, l, 12 + i, r] }; }
        e.section = s; window.ms = []; let t0, sum = 0;
        const c = document.querySelector('[data-slot=agility-canvas]');
        c.addEventListener('pointermove', () => { t0 = performance.now(); }, true);
        window.addEventListener('pointermove', () => { window.ms.push(performance.now() - t0); }); })()`);
      const to = await d.block('title');
      const h = await d.carry('blue', { x: to.x + 40, y: to.y }, { chosen, modifiers });
      const ms = (await tab.evaluate('ms')).filter((x) => x > 0.3); first.push(ms[0]); rest.push(...ms.slice(1));
      await h.let();
      await d.wait("document.querySelector('bp-agility').readOnly === false");
    }
    rest.sort((a, b) => a - b); const r = (x) => Math.round(x * 10) / 10;
    console.log('SPEED', more + 7, 'blocks,', who, '| first', first.map(r).join(' '), '| after:', rest.length, 'places, median', r(rest[rest.length >> 1]), 'max', r(rest.at(-1)));
  }
});
