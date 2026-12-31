import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { openView } from '../test-support/view-tools.mjs';

const CONTROL = '[data-slot=agility-viewport-bar] ui-segmented-control';
const CASES = [[390, 375], [450, 430], [768, 768], [1024, 768], [1280, 1280], [1700, 1280], [1920, 1440], [320, 375]];

async function until(read, what) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await read()) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

test('the canvas starts at the widest fitting frame and keeps a width picked by keyboard', {
  timeout: 60000,
}, async (t) => {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try {
      if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  assert.ok(pid, 'the test owns its Chrome instance');
  tab = await openTab(port);
  const { send, evaluate, key } = tab;
  const resize = (width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: width < 500 ? 1300 : 1000, deviceScaleFactor: 1, mobile: false });
  const read = () => evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    const canvas = editor.querySelector('[data-slot=agility-canvas]');
    const control = document.querySelector('${CONTROL}');
    const checked = [...control.querySelectorAll('[aria-checked=true]')];
    return {
      canvas: canvas.getBoundingClientRect().width, frame: canvas.dataset.frame,
      selected: checked.map((item) => item.getAttribute('value')), control: control.value,
      status: document.querySelector('[data-slot=agility-viewport-status]').textContent,
      editorOverflow: editor.scrollWidth - editor.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
  const evidence = process.env.AGILITY_EVIDENCE_DIR;
  const screenshot = async (name) => {
    if (!evidence) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, name), Buffer.from(data, 'base64'));
  };

  for (const scheme of evidence ? ['light', 'dark'] : ['light']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    for (const [windowWidth, width] of CASES) {
      await resize(windowWidth);
      assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(() => evaluate(`document.readyState === 'complete'
        && document.querySelector('bp-agility')?.readOnly === false && !!document.querySelector('${CONTROL}')`)
        .catch(() => false), 'the editor');
      await evaluate('document.fonts.ready');
      const frame = width < 768 ? 'compact' : 'wide';
      const name = `${windowWidth}px ${scheme}`;
      const state = await read();
      // A Compact width fits the window and says so; a Wide one stays at 1:1 and scrolls inside the editor.
      const narrowed = frame === 'compact' && width > windowWidth;
      assert.deepEqual(state, {
        canvas: narrowed ? windowWidth : width, frame, selected: [String(width)], control: String(width),
        status: `${width} px · ${width < 768 ? 'Compact' : 'Wide'}${narrowed ? ', fit to the window' : ''}`,
        editorOverflow: narrowed ? 0 : Math.max(0, width - windowWidth), pageOverflow: 0,
      }, name);

      await screenshot(`editor-${windowWidth}-${scheme}.png`);

      if (windowWidth !== 768) continue;
      const focus = () => evaluate(`document.activeElement.closest('${CONTROL}')
        ? document.activeElement.getAttribute('value') : null`);
      await openView(tab);
      await until(async () => (await focus()) !== null, 'focus in the menu');
      assert.equal(await focus(), '768', 'View opens on the selected width');
      await screenshot(`focus-768-${scheme}.png`);
      // Nothing picked yet: the width follows the window, as a fresh load there would, and focus goes with it.
      const follows = async (windowWidth, width, status) => {
        await resize(windowWidth);
        await until(async () => (await read()).control === String(width), `the ${width} px width at ${windowWidth}`);
        const state = await read();
        assert.deepEqual([state.control, state.selected, state.canvas, state.frame, state.status],
          [String(width), [String(width)], width, width < 768 ? 'compact' : 'wide', status], `${windowWidth}px`);
        await until(async () => (await focus()) === String(width), `focus on ${width}`);
      };
      await follows(390, 375, '375 px · Compact');
      await follows(768, 768, '768 px · Wide');
      await key('ArrowRight');
      await until(async () => (await read()).canvas === 1280, 'the keyboard choice');
      assert.equal(await focus(), '1280');
      await resize(1024);
      const manual = await read();
      assert.equal(manual.canvas, 1280);
      assert.deepEqual(manual.selected, ['1280']);
      assert.equal(manual.status, '1280 px · Wide');
      assert.equal(manual.editorOverflow, 256, 'the manually chosen frame remains at 1:1');
      await resize(390);
      await setTimeout(500);
      const held = await read();
      assert.deepEqual([held.control, held.selected, held.canvas, held.frame], ['1280', ['1280'], 1280, 'wide'],
        'a picked width holds through a resize to a phone width');
    }
  }
});
