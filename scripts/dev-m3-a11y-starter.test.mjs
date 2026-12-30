import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openTab } from '../test-support/details.mjs';
import { startDevServer } from './dev.mjs';
import { checkPage, reader } from './dev-m3-a11y.mjs';
import { findChrome, freePort, startTestChrome } from './lib/chrome.mjs';
import { corpus, keyOf, summary } from './lib/m3-accessibility.mjs';

checkPage('h1');

// The newsletter, lamp and RSVP pages as a reader meets them on /live: outline, names, reading order, contrast and
// Tab. They hold the kinds of block the starter lacks. The editor around them is the starter's, walked above.
test('A11Y-1 on the published newsletter, lamp and RSVP pages', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'A11Y-1 requires Chrome');
  const port = await freePort();
  const server = await startDevServer(0);
  t.after(() => server.close());
  ok(await startTestChrome(t, port), 'Chrome started');
  const { origin } = new URL(server.url);
  const pages = corpus().slice(1);
  deepEqual(pages.map((s) => keyOf(s.blocks)), ['head', 'p-title', 'rsvp']);
  for (const section of pages) {
    const { blocks } = section, key = keyOf(blocks);
    const saved = await fetch(origin + '/api/draft', { method: 'PUT',
      body: JSON.stringify({ section, fields: key === 'rsvp' ? summary : [] }) });
    equal(saved.status, 200);
    const live = origin + '/live?rev=' + encodeURIComponent((await saved.json()).rev);
    for (const [width, scheme] of /** @type {const} */ ([[390, 'dark'], [1280, 'light']])) {
      const tab = { ...await openTab(port), port };
      try {
        const row = await reader(tab, live, blocks, width, scheme);
        ok(row.samples >= blocks.length, `${key} ${width} ${scheme}: missing text samples`);
      } finally { await tab.close(); }
    }
  }
});
