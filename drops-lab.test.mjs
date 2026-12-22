import { test } from 'node:test';
import { startDevServer } from './dev.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { DROPS, dropper } from '../test-support/drops.mjs';
test('drops', { timeout: 600000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0); let pid, tab;
  t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); } });
  pid = await startTestChrome(t, port); tab = await openTab(port);
  const d = dropper(tab, server.url);
  for (const [width, height, font] of [[1440, 3600, 16], [390, 3600, 16]]) for (const [id, at, side] of DROPS) {
    try { await d.open(width, 4600, font); console.log('DROP', JSON.stringify({ width, font, ...await d.drop(id, at, side) })); }
    catch (e) { console.log('DROP', width, id, at, String(e?.stack ?? e).slice(0, 500)); }
  }
  for (const width of [1440, 390]) for (const [id, dy] of [['red', 300], ['red', -120], ['lead', 200], ['note', 60], ['tall', -400], ['title', 500]]) {
    await d.open(width, 4600);
    await tab.evaluate(`document.querySelector('bp-agility').select(['${id}'])`);
    const was = await d.block(id), grip = await d.box(`[data-block-id=${id}] [data-resize=s]`), x = grip.x + 7, y = grip.y + 7;
    await d.mouse('mouseMoved', x, y); await d.mouse('mousePressed', x, y, 1);
    for (let i = 1; i <= 6; i++) await d.mouse('mouseMoved', x, y + dy * i / 6, 1);
    const shown = await d.box('[data-slot=agility-ghost]'); await d.mouse('mouseReleased', x, y + dy);
    await new Promise((r) => setTimeout(r, 500));
    const now = await d.block(id);
    console.log('PULL', JSON.stringify({ width, id, dy, was: Math.round(was.y + was.h), shown: Math.round(shown.y + shown.h), landed: Math.round(now.y + now.h),
      area: (await d.draft()).section.layout.frames[width === 390 ? 'compact' : 'wide'].places[id].area }));
  }
});
