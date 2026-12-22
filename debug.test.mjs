import { test } from 'node:test';
import { startDevServer } from './dev.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { dropper } from '../test-support/drops.mjs';
test('debug', { timeout: 600000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0); let pid, tab;
  t.after(async () => { try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); } });
  pid = await startTestChrome(t, port); tab = await openTab(port);
  const d = dropper(tab, server.url);
  const look = () => tab.evaluate(`[...document.querySelectorAll('bp-agility > [data-slot=agility-canvas]')].map((c) => ({ rows: getComputedStyle(c).gridTemplateRows, gap: getComputedStyle(c).rowGap, w: c.getBoundingClientRect().width, article: c.dataset.article, style: c.getAttribute('style'),
    at: [...c.children].filter((n) => n.dataset.blockId).map((n) => [n.dataset.blockId, n.dataset.area, Math.round(n.getBoundingClientRect().top - c.getBoundingClientRect().top), Math.round(n.getBoundingClientRect().height)].join(' ')) }))`);
  await d.open(1440, 4600);
  const near = await d.block('blue');
  console.log('DBG before', JSON.stringify(await look()));
  const held = await d.carry('red', { x: near.x + near.w, y: near.y });
  console.log('DBG held', JSON.stringify(await look()), JSON.stringify(held.shown));
  await held.let(); await new Promise((r) => setTimeout(r, 600));
  console.log('DBG after', JSON.stringify(await look()), JSON.stringify((await d.draft()).section.layout.frames.wide.places), JSON.stringify(await d.block('red')));
});
