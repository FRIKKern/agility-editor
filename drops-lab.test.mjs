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
    try { await d.open(width, height, font); console.log('DROP', JSON.stringify({ width, font, ...await d.drop(id, at, side) })); }
    catch (e) { console.log('DROP', width, id, at, String(e?.stack ?? e).slice(0, 500)); }
  }
});
