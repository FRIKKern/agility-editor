// The surface switch by arrow key: focus stays on the switch, so the focused radio stays fully in the window, nothing
// drawn over it, with its ring; the page doesn't move; and the status beside the switch says which surface is shown.
// Enter then brings the chosen preview into view. Set AGILITY_ARROWS_EVIDENCE to a folder to keep screenshots.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_ARROWS_EVIDENCE;
const ITEM = '[data-slot=agility-surface-bar] ui-segmented-control-item';
const KEYS = { ArrowRight: 39, ArrowLeft: 37, Enter: 13 };

// The focused radio, its box in the window, whether the topmost element at each corner and its centre is the radio
// (nothing drawn over it), and its ring.
const FOCUSED = `(() => {
  const radio = document.activeElement;
  const box = radio.getBoundingClientRect();
  const points = [[box.left + 2, box.top + 2], [box.right - 2, box.top + 2], [box.left + 2, box.bottom - 2],
    [box.right - 2, box.bottom - 2], [(box.left + box.right) / 2, (box.top + box.bottom) / 2]];
  return { value: radio.getAttribute('value'), role: radio.getAttribute('role'),
    inside: box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth && box.height > 0,
    clear: points.every(([x, y]) => radio.contains(document.elementFromPoint(x, y))),
    ring: radio.matches(':focus-visible') && getComputedStyle(radio).boxShadow !== 'none',
    scrollY: Math.round(scrollY),
    status: document.querySelector('[data-slot=agility-surface-status]').textContent };
})()`;

test('the arrow keys keep the focused radio fully in view, and the status says which surface is shown',
  { timeout: 240000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    ok(port > 18000 || port < 8792, `port ${port}`);
    const server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    if (EVIDENCE) await mkdir(EVIDENCE, { recursive: true });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send } = tab;
    const until = async (/** @type {string} */ expression, /** @type {string} */ what) => {
      const deadline = Date.now() + 30000;
      while (!await evaluate(expression).catch(() => false)) {
        ok(Date.now() < deadline, what);
        await setTimeout(50);
      }
    };
    const press = async (/** @type {keyof KEYS} */ key) => {
      const params = { key, code: key, windowsVirtualKeyCode: KEYS[key] };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...params });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      await setTimeout(150);
    };

    for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
      for (const theme of ['light', 'dark']) {
        const at = `${width}-${theme}`;
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await until(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false`,
          `${at}: the editor is ready`);
        await evaluate(`document.querySelector('${ITEM}[value=web]').focus()`);
        for (const [key, value, said] of /** @type {const} */ ([['ArrowRight', 'email', 'Showing the email.'],
          ['ArrowRight', 'tui', 'Showing the Terminal view.'], ['ArrowLeft', 'email', 'Showing the email.'],
          ['ArrowLeft', 'web', 'Showing the Web page.']])) {
          await press(key);
          const focused = await evaluate(FOCUSED);
          deepEqual({ ...focused, status: undefined }, { value, role: 'radio', inside: true, clear: true, ring: true,
            scrollY: 0, status: undefined }, `${at} ${key} to ${value}: ${JSON.stringify(focused)}`);
          ok(focused.status.startsWith(said), `${at}: the status says it: ${focused.status}`);
          if (EVIDENCE && value === 'email' && key === 'ArrowRight') {
            const { data } = await send('Page.captureScreenshot', { format: 'png' });
            await writeFile(join(EVIDENCE, `arrow-email-${at}.png`), Buffer.from(data, 'base64'));
          }
        }
        // Enter still brings the chosen preview into view, with focus on its heading.
        await press('ArrowRight');
        await press('Enter');
        const heading = await evaluate(`(() => { const box = document.activeElement.getBoundingClientRect();
          return [document.activeElement.id, box.top >= 0 && box.bottom <= innerHeight]; })()`);
        deepEqual(heading, ['mail-preview-heading', true], `${at}: Enter`);
      }
    }
  });
