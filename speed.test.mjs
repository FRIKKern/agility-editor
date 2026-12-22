import { test } from 'node:test';
import { startDevServer } from './dev.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { dropper } from '../test-support/drops.mjs';
test('speed', { timeout: 200000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0); let pid, tab;
  t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); } });
  pid = await startTestChrome(t, port); tab = await openTab(port); const d = dropper(tab, server.url);
  for (const more of [0, 30, 100]) {
    await d.open(1440, 900);
    await tab.evaluate(`(() => { const e = document.querySelector('bp-agility'), s = e.section;
      for (let i = 0; i < ${more}; i++) { s.blocks.push({ id: 'x' + i, type: 'paragraph', text: 'Boats and water. '.repeat(20) }); s.layout.frames.wide.places['x' + i] = { area: [11 + i, 5, 12 + i, 21] }; }
      e.section = s; window.ms = []; const c = document.querySelector('[data-slot=agility-canvas]');
      c.addEventListener('pointermove', () => { window.t0 = performance.now(); }, true);
      window.addEventListener('pointermove', () => { window.ms.push(performance.now() - window.t0); }); })()`);
    const n = await d.next('red'); const h = await d.carry('blue', n);
    console.log('SPEED', more + 7, 'blocks, ms per move', JSON.stringify((await tab.evaluate('ms')).map((x) => Math.round(x * 10) / 10)));
    await h.let();
    if (more) { await d.wait("document.querySelector('bp-agility').readOnly === false"); await tab.evaluate('window.ms = []'); const to = await d.next('lead'); const k = await d.carry('red', to); console.log('SPEED up past the tall row', more + 7, JSON.stringify((await tab.evaluate('ms')).map((x) => Math.round(x * 10) / 10))); await k.let(); }
  }
});
