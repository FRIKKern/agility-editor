import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 23600 + process.pid % 1500;
const TRIGGER = '[data-slot=agility-viewport-bar] [data-slot=select-trigger]';

async function until(read) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await read()) return;
    await setTimeout(50);
  }
  assert.fail('The viewport did not reach the requested state.');
}

test('the standalone viewport exposes a read-only stress grid while preserving the editing canvas', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  assert.equal(await chromeUp(PORT), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
  });
  pid = await startChrome(PORT);
  tab = await openTab(PORT);
  const { send, evaluate, click } = tab;
  assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => evaluate(`document.querySelector('bp-agility')?.readOnly === false
    && !!customElements.get('ui-select') && !!document.querySelector(${JSON.stringify(TRIGGER)})`));

  await click(TRIGGER);
  const item = '[data-slot=select-item][value="heading-3x"]';
  await until(() => evaluate(`!!document.querySelector(${JSON.stringify(item)})`));
  await click(item);
  await until(() => evaluate(`document.querySelector('[data-slot=agility-stress]')?.hidden === false`));
  assert.deepEqual(await evaluate(`(() => {
    const preview = document.querySelector('[data-slot=agility-stress]');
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
