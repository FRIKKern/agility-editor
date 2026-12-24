// The surface switch by arrow key: focus stays on the switch, so the focused radio stays fully in the window, nothing
// drawn over it, with its ring; the page doesn't move; and the status beside the switch says which surface is shown.
// The chosen preview sits right under the header, so its top and heading are in the window too, uncovered, between
// the switch and the canvas; Web shows none. At 200 % text the preview leaves the canvas half the window.
// Enter then brings the chosen preview into view. Set AGILITY_ARROWS_EVIDENCE to a folder to keep screenshots.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { reach } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_ARROWS_EVIDENCE;
const ITEM = '[data-slot=agility-surface-bar] ui-segmented-control-item';
const KEYS = { ArrowRight: 39, ArrowLeft: 37, Enter: 13, Tab: 9 };

// The open preview: its top and heading in the window and on top, under the switch and over the canvas.
const PREVIEW = `((radio) => {
  const region = ['mail-preview', 'tui-preview'].map((id) => document.getElementById(id)).find((r) => !r.hidden);
  if (!region) return null;
  const box = region.getBoundingClientRect();
  const heading = region.querySelector('h2').getBoundingClientRect();
  const canvas = document.querySelector('[data-slot=agility-canvas]').getBoundingClientRect();
  const hit = document.elementFromPoint(heading.left + 4, (heading.top + heading.bottom) / 2);
  return { id: region.id, top: box.top >= 0 && heading.bottom <= innerHeight, clear: region.contains(hit),
    order: radio.bottom <= box.top && box.bottom <= canvas.top, room: canvas.top - box.top <= innerHeight / 2 };
})`;
// The focused radio, its box in the window, whether the topmost element at each corner and its centre is the radio or
// the control it sits in (nothing drawn over it; at 200 % text its stepped corner shows the control), and its ring.
const FOCUSED = `(() => {
  const radio = document.activeElement;
  const box = radio.getBoundingClientRect();
  const points = [[box.left + 2, box.top + 2], [box.right - 2, box.top + 2], [box.left + 2, box.bottom - 2],
    [box.right - 2, box.bottom - 2], [(box.left + box.right) / 2, (box.top + box.bottom) / 2]];
  return { value: radio.getAttribute('value'), role: radio.getAttribute('role'),
    inside: box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth && box.height > 0,
    clear: points.map(([x, y]) => document.elementFromPoint(x, y)).every((hit) => radio.contains(hit)
      || hit?.contains(radio)),
    ring: radio.matches(':focus-visible') && getComputedStyle(radio).boxShadow !== 'none',
    scrollY: Math.round(scrollY),
    status: document.querySelector('[data-slot=agility-surface-status]').textContent, preview: ${PREVIEW}(box) };
})()`;

/** A dev server and a Chrome tab on it, closed after the test. @param {import('node:test').TestContext} t */
async function session(t) {
  const port = await freePort();
  ok(port > 18000 || port < 8792, `port ${port}`);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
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
    // Without its letter Enter presses no button.
    await send('Input.dispatchKeyEvent', key === 'Enter' ? { type: 'keyDown', text: '\r', ...params }
      : { type: 'rawKeyDown', ...params });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    await setTimeout(150);
  };
  return { evaluate, send, until, press, server };
}

test('the arrow keys keep the focused radio fully in view, and the status says which surface is shown',
  { timeout: 240000, skip: !findChrome() }, async (t) => {
    const { evaluate, send, until, press, server } = await session(t);
    if (EVIDENCE) await mkdir(EVIDENCE, { recursive: true });

    // The last pass is 1440 × 900 at 200 % text (Chrome's font size at 32 px), light and dark.
    for (const [width, height, font, themes] of /** @type {const} */ ([[390, 844, 16, ['light', 'dark']],
      [768, 1024, 16, ['light', 'dark']], [1440, 900, 16, ['light', 'dark']], [1680, 1050, 16, ['light', 'dark']],
      [1440, 900, 32, ['light', 'dark']]])) {
      for (const theme of themes) {
        const at = `${width}-${font}-${theme}`, tight = width * 16 / font < 1000;
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
        equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await until(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false`,
          `${at}: the editor is ready`);
        await reach(evaluate, `${ITEM}[value=web]`);
        await evaluate(`document.querySelector('${ITEM}[value=web]').focus()`);
        for (const [key, value, said, id] of /** @type {const} */ ([
          ['ArrowRight', 'email', 'Showing the email.', 'mail-preview'],
          ['ArrowRight', 'tui', 'Showing the Terminal view.', 'tui-preview'],
          ['ArrowLeft', 'email', 'Showing the email.', 'mail-preview'],
          ['ArrowLeft', 'web', 'Showing the Web page.', null]])) {
          await press(key);
          const focused = await evaluate(FOCUSED);
          const preview = id && { id, top: true, clear: true, order: true, room: true };
          // In little room the surfaces go back into More with Web, and the focus to its button.
          const kept = value === 'web' && tight ? { value: null, role: null } : { value, role: 'radio' };
          deepEqual({ ...focused, status: undefined }, { ...kept, inside: true, clear: true, ring: true,
            scrollY: 0, status: undefined, preview }, `${at} ${key} to ${value}: ${JSON.stringify(focused)}`);
          ok(focused.status.startsWith(said), `${at}: the status says it: ${focused.status}`);
          if (EVIDENCE && key === 'ArrowRight') {
            const { data } = await send('Page.captureScreenshot', { format: 'png' });
            await writeFile(join(EVIDENCE, `arrow-${value}-${at}.png`), Buffer.from(data, 'base64'));
          }
        }
        // Enter still brings the chosen preview into view, with focus on its heading.
        if (tight) await press('Enter');
        await press('ArrowRight');
        await press('Enter');
        const heading = await evaluate(`(() => { const box = document.activeElement.getBoundingClientRect();
          return [document.activeElement.id, box.top >= 0 && box.bottom <= innerHeight]; })()`);
        deepEqual(heading, ['mail-preview-heading', true], `${at}: Enter`);
      }
    }
    await send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
  });

// The focused control in the open preview: whole in the window, on top at its centre, and, with the preview itself,
// above a pinned sheet. The email's frame and the Terminal's can be taller than the preview, which scrolls them: for
// those, that is the part the preview shows.
const STOP = `(() => {
  const el = document.activeElement;
  const region = el.closest('[data-slot=agility-preview-dock] > *');
  const own = el.getBoundingClientRect(), shown = region?.getBoundingClientRect() ?? own;
  const box = !el.matches('iframe, pre') ? own : { left: own.left, right: own.right,
    top: Math.max(own.top, shown.top), bottom: Math.min(own.bottom, shown.bottom) };
  const sheet = document.querySelector('.inspector');
  const pinned = getComputedStyle(sheet).position === 'sticky' && sheet.getBoundingClientRect().height > 0;
  const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
  return { name: (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40), pinned,
    inPreview: !!el.closest('[data-slot=agility-preview-dock]'), whole: box.top >= 0 && box.bottom <= innerHeight,
    onTop: !!hit && (el.contains(hit) || hit.contains(el)),
    clear: !pinned || Math.max(box.bottom, shown.bottom) <= sheet.getBoundingClientRect().top };
})()`;

test('with a block selected, Tab through the open preview never lands under the inspector sheet', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const { evaluate, send, until, press, server } = await session(t);
  for (const [width, height, font] of [[390, 844, 16], [1440, 900, 32]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    for (const [presses, id] of /** @type {const} */ ([[1, 'mail-preview'], [2, 'tui-preview']])) {
      const at = `${width}-${font} ${id}`;
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false`,
        `${at}: the editor is ready`);
      equal(await evaluate(`document.querySelector('bp-agility').focusBlock('h1')`), true, `${at}: h1 selected`);
      await reach(evaluate, `${ITEM}[value=web]`);
      await evaluate(`document.querySelector('${ITEM}[value=web]').focus()`);
      for (let i = 0; i < presses; i++) await press('ArrowRight');
      await until(`!document.getElementById('${id}').hidden`, `${at}: the preview opens`);
      const stops = [];
      for (let i = 0; i < 40; i++) {
        await press('Tab');
        const stop = await evaluate(STOP);
        if (stops.length && !stop.inPreview) break;
        if (stop.inPreview) stops.push(stop);
      }
      ok(stops.length > 0 && stops.every((stop) => stop.pinned), `${at}: Tab reached the preview, sheet pinned`);
      deepEqual(stops.filter((stop) => !stop.whole || !stop.onTop || !stop.clear), [],
        `${at}: every stop in the preview is whole, on top and above the sheet`);
    }
  }
  await send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
});
