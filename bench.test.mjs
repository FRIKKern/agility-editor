import { test } from 'node:test';
import { startDevServer } from './dev.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { dropper } from '../test-support/drops.mjs';
test('bench', { timeout: 200000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0); let pid, tab;
  t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); } });
  pid = await startTestChrome(t, port); tab = await openTab(port); const d = dropper(tab, server.url);
  for (const more of [0, 30, 100]) {
    await d.open(1440, 900);
    console.log('BENCH', more + 7, JSON.stringify(await tab.evaluate(`(async () => {
      const e = document.querySelector('bp-agility'), s = e.section;
      for (let i = 0; i < ${more}; i++) { s.blocks.push({ id: 'x' + i, type: 'paragraph', text: 'Boats and water. '.repeat(20) }); s.layout.frames.wide.places['x' + i] = { area: [11 + i, 5, 12 + i, 21] }; }
      e.section = s; await new Promise((r) => setTimeout(r, 200));
      const { renderCanvas, keepRoom } = await import('/src/canvas/grid.js');
      const canvas = document.querySelector('[data-slot=agility-canvas]'), H = { position: 'fixed', top: '0', left: '0', boxSizing: 'border-box', visibility: 'hidden', width: canvas.getBoundingClientRect().width + 'px' };
      const med = (a) => { a.sort((x, y) => x - y); return Math.round(a[a.length >> 1] * 10) / 10; };
      const time = (n, f) => { const a = []; for (let i = 0; i < n; i++) { const t = performance.now(); f(i); a.push(performance.now() - t); } return med(a); };
      const mk = () => { const c = canvas.cloneNode(false); Object.assign(c.style, H); return c; };
      const draw = (c) => { renderCanvas(c, e.section, 'wide', { selected: [], lifted: null, fitContent: true }); keepRoom(c); };
      const read = (c) => { c.getBoundingClientRect(); for (const n of [...c.children].slice(0, 1)) n.getBoundingClientRect(); };
      const move = (c, i) => { const n = c.querySelector('[data-block-id=blue]'); n.style.gridColumn = (5 + i % 10) + ' / ' + (11 + i % 10); n.style.gridRow = (7 + i % 2) + ' / ' + (8 + i % 2); };
      const out = {};
      out.fresh = time(9, () => { const c = mk(); canvas.after(c); draw(c); read(c); c.remove(); });
      out.freshBuildOnly = time(9, () => { const c = mk(); draw(c); });
      const kept = mk(); draw(kept);
      out.reattach = time(9, (i) => { move(kept, i); canvas.after(kept); read(kept); kept.remove(); });
      out.reattachHead = time(9, (i) => { move(kept, i); e.append(kept); read(kept); kept.remove(); });
      canvas.after(kept); read(kept);
      out.attachedMove = time(15, (i) => { move(kept, i); read(kept); });
      kept.style.contain = 'strict'; kept.style.height = '20000px'; read(kept);
      out.attachedContained = time(15, (i) => { move(kept, i); read(kept); });
      kept.remove();
      out.canvasItself = time(5, (i) => { move(canvas, i); read(canvas); });
      return out; })()`)));
  }
});
