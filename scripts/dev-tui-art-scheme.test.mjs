import { deepEqual, equal, notEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { openTab, startServer } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { startPage } from './lib/start-page.mjs';

test('transparent Terminal art follows a local scheme override with the system scheme fixed', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startServer();
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);

  const seen = await tab.evaluate(`(async () => {
    const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
    for (let frame = 0; frame < 180 && document.readyState !== 'complete'; frame++) await nextFrame();
    const { createTuiPreviewPanel } = await import('/src/chrome/tui-preview-panel.js');
    const host = document.querySelector('#mount');
    const ground = (node) => getComputedStyle(node).backgroundColor;
    const bodyGround = ground(document.body);
    host.dataset.colorScheme = 'dark';
    host.style.backgroundColor = 'var(--ui-background)';
    const darkGround = ground(host);

    // A 6×4 PNG with transparent columns followed by two opaque bands, one from each scheme.
    const canvas = document.createElement('canvas');
    canvas.width = 6;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    [bodyGround, darkGround].forEach((colour, index) => {
      context.fillStyle = colour;
      context.fillRect(2 + index * 2, 0, 2, 4);
    });
    const section = ${JSON.stringify(startPage())};
    section.blocks.find(({ id }) => id === 'img').src = canvas.toDataURL();

    const panel = createTuiPreviewPanel(document);
    host.append(panel.element);
    panel.sync({ section });
    panel.controls.querySelector('ui-segmented-control')
      .dispatchEvent(new CustomEvent('valuechange', { detail: { value: '120' } }));
    const pre = panel.element.querySelector('pre');
    const probe = document.createElement('span');
    const expectedPaint = (colour) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const rgb = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).join(', ');
      probe.style.backgroundImage = 'linear-gradient(rgb(' + rgb + ') 50%, rgb(' + rgb + ') 50%)';
      return probe.style.backgroundImage;
    };
    const painted = async (colour) => {
      const expected = expectedPaint(colour);
      let actual;
      for (let frame = 0; frame < 180; frame++) {
        actual = pre.querySelector('span[aria-hidden=true]')?.style.backgroundImage;
        if (actual === expected) break;
        await nextFrame();
      }
      return { actual, expected, ground: ground(pre) };
    };
    const dark = await painted(darkGround);
    host.dataset.colorScheme = 'light';
    const light = await painted(bodyGround);
    panel.destroy();
    return { dark, light, bodyGround, darkGround, osDark: matchMedia('(prefers-color-scheme: dark)').matches };
  })()`);
  equal(seen.osDark, false);
  notEqual(seen.bodyGround, seen.darkGround);
  deepEqual(seen.dark, { actual: seen.dark.expected, expected: seen.dark.expected, ground: seen.darkGround });
  deepEqual(seen.light, { actual: seen.light.expected, expected: seen.light.expected, ground: seen.bodyGround });
  notEqual(seen.dark.actual, seen.light.actual);
});
