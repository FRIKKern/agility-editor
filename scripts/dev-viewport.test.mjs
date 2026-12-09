import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort } from '../test-support/chrome-env.mjs';

const TRIGGER = '[data-slot=agility-viewport-bar] [data-slot=select-trigger]';

async function until(read) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await read()) return;
    await setTimeout(50);
  }
  assert.fail('The viewport did not reach the requested state.');
}

// Serves the editor, opens it in a fresh Chrome at the given window width and waits for the viewport bar.
async function openEditor(t, width) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startChrome(port);
  tab = await openTab(port);
  if (width) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => tab.evaluate(`document.querySelector('bp-agility')?.readOnly === false
    && !!customElements.get('ui-select') && !!document.querySelector(${JSON.stringify(TRIGGER)})`));
  return tab;
}

test('the standalone viewport exposes a read-only stress grid while preserving the editing canvas', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const { send, evaluate, click } = await openEditor(t);
  await click(TRIGGER);
  const item = '[data-slot=select-item][value="heading-3x"]';
  await until(() => evaluate(`!!document.querySelector(${JSON.stringify(item)})`));
  await click(item);
  await until(() => evaluate(`document.querySelector('[data-slot=agility-stress-canvas]')?.hidden === false`));
  assert.deepEqual(await evaluate(`(() => {
    const preview = document.querySelector('[data-slot=agility-stress-canvas]');
    const canvases = [...document.querySelectorAll('bp-agility [data-slot="agility-canvas"]')];
    return [canvases.length, canvases[0].hidden, getComputedStyle(preview).display,
      preview.querySelectorAll('[tabindex], a[href], [data-resize]').length];
  })()`), [1, true, 'grid', 0]);
  const { nodes } = await send('Accessibility.getFullAXTree');
  assert.ok(nodes.some((node) => !node.ignored && node.role?.value === 'region'
    && node.name?.value === 'Copy stress preview'));
  assert.ok(nodes.some((node) => !node.ignored && node.role?.value === 'heading'
    && /^Welcome Welcome/.test(node.name?.value ?? '')));

  const state = await evaluate(`(async () => {
    const { mountViewport } = await import('/src/chrome/viewport-mount.js');
    const host = document.createElement('bp-agility');
    document.body.append(host);
    const section = structuredClone(document.querySelector('bp-agility').section);
    delete section.layout.frames.compact;
    host.section = section;
    const canvas = host.querySelector('[data-slot=agility-canvas]');
    host.style.setProperty('overflow-x', 'scroll', 'important');
    canvas.style.inlineSize = '640px';
    const mount = mountViewport(host, { width: 375 });
    const refused = [mount.setWidth(375), host.frame, mount.state.width];
    canvas.querySelector('[data-block-id]').focus();
    const startedOnCanvas = canvas.contains(document.activeElement);
    mount.setStress('heading-3x');
    const focusMoved = mount.bar.contains(document.activeElement);
    mount.destroy();
    mount.destroy();
    return { refused, startedOnCanvas, focusMoved, restored: [host.style.overflowX,
      host.style.getPropertyPriority('overflow-x'), canvas.style.inlineSize, canvas.hidden],
      destroyed: [mount.setWidth(1440), mount.setGuides(true), mount.setStress('rtl')] };
  })()`);
  assert.deepEqual(state, {
    refused: [false, 'wide', 1280], startedOnCanvas: true, focusMoved: true,
    restored: ['scroll', 'important', '640px', false], destroyed: [false, false, false],
  });
});

test('at 375 px no width overflows the page; a wider canvas scrolls inside the editor at 1:1', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const { evaluate, click } = await openEditor(t, 375);
  const measure = `(() => {
    const editor = document.querySelector('bp-agility');
    const shown = editor.querySelector('[data-slot$=canvas]:not([hidden])');
    const bar = document.querySelector('[data-slot=agility-viewport-bar]');
    const page = document.documentElement;
    const gutter = parseFloat(getComputedStyle(bar).paddingInlineStart);
    const inBar = gutter > 0 && [...bar.querySelectorAll('*')].every((node) => {
      const { left, right, width } = node.getBoundingClientRect();
      return !width || left >= gutter && right <= page.clientWidth - gutter;
    });
    editor.scrollLeft = editor.scrollWidth;
    const edge = shown.getBoundingClientRect().right <= editor.getBoundingClientRect().right;
    const editorBar = editor.querySelector('[data-slot=agility-bar]').getBoundingClientRect().left >= 0;
    const scrolled = editor.scrollLeft;
    editor.scrollLeft = 0;
    return { width: shown.getBoundingClientRect().width, page: page.scrollWidth - page.clientWidth,
      inBar, edge, editorBar, scrolls: scrolled > 0 };
  })()`;
  const widths = [375, 430, 768, 1280, 1440];
  for (const stress of [false, true]) {
    if (stress) {
      await click(TRIGGER);
      await until(() => evaluate(`!!document.querySelector('[data-slot=select-item][value=rtl]')`));
      await click('[data-slot=select-item][value=rtl]');
      await until(() => evaluate(`document.querySelector('[data-slot=agility-stress-canvas]')?.hidden === false`));
    }
    for (const width of stress ? [1440, 375] : widths) {
      await click(`[data-slot=agility-viewport-bar] ui-segmented-control-item[value="${width}"]`);
      await until(() => evaluate(`!!document.querySelector('bp-agility [data-viewport="${width}"]:not([hidden])')`));
      assert.deepEqual(await evaluate(measure), {
        width, page: 0, inBar: true, edge: true, editorBar: true, scrolls: true,
      }, `${width} px${stress ? ', copy stress' : ''}`);
    }
  }
});
