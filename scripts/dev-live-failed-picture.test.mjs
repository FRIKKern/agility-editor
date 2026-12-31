// A picture that doesn't load on /live says so in words over its own box. The box must be tall enough for those words
// at every width, so a reader at 320 px gets "This picture can't be shown." and the alt text whole, not cut.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { UNSHOWN } from '../src/canvas/figure.js';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { ciFont, freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const ALTS = ['', 'A missing photo', 'A harbour at dawn, with three boats tied to the pier and gulls over the water'];

// The failed image's box beside a probe drawn with its ::after's words and box, at the same width.
const MEASURE = `(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  return [...document.querySelectorAll('img[data-block^=gone]')].map((img) => {
    const after = getComputedStyle(img, '::after'), box = img.getBoundingClientRect();
    const probe = document.createElement('div');
    for (const name of ['font', 'line-height', 'padding', 'border', 'box-sizing', 'white-space', 'text-align'])
      probe.style.setProperty(name, after.getPropertyValue(name));
    Object.assign(probe.style, { position: 'absolute', width: box.width + 'px', visibility: 'hidden' });
    probe.textContent = ${JSON.stringify(UNSHOWN)} + '\\n' + img.alt;
    document.body.append(probe);
    const need = probe.getBoundingClientRect().height;
    probe.remove();
    return { failed: img.complete && img.naturalWidth === 0, words: after.content, height: box.height, need,
      right: box.right };
  });
})()`;

test('/live gives a picture that fails room for its words at 320 and 1440, light and dark', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab;
  await ciFont(send);
  const section = createM1Page();
  section.blocks.push(...ALTS.map((alt, i) => ({ id: `gone-${i}`, type: 'image', src: `/no-picture-${i}.png`, alt })));
  const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify({ section }) });
  equal(put.status, 200);
  for (const width of [320, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const theme of ['light', 'dark']) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      const url = new URL('/live', server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      const deadline = Date.now() + 15000;
      while (!(await evaluate(`document.readyState === 'complete'
        && document.querySelectorAll('img[data-block^=gone]').length === ${ALTS.length}`).catch(() => false))) {
        ok(Date.now() < deadline, '/live did not load');
        await setTimeout(50);
      }
      const pictures = await evaluate(MEASURE);
      equal(pictures.length, ALTS.length);
      for (const [i, picture] of pictures.entries()) {
        const at = `${width} ${theme} ${ALTS[i].slice(0, 12)}: ${JSON.stringify(picture)}`;
        ok(picture.failed, at);
        ok(picture.words.includes(UNSHOWN), at);
        ok(picture.height + 0.5 >= picture.need, `the words fit: ${at}`);
        ok(picture.right <= width + 0.5, `nothing past the edge: ${at}`);
      }
    }
  }
});
