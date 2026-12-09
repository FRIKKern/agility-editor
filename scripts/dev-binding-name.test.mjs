import { deepEqual, equal, fail } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PARAGRAPH = '[data-block-id=p1] p';
const SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const CREATE = '#field-binding ui-button[aria-label="Create and bind field"] [data-slot=button]';
const STORED = 'Start with a shape. See how it fits on a wide or compact page.';
const PLACEHOLDER = '[summary: no value yet]';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the Field binding panel names a paragraph as it appears on the canvas', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startChrome(port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  const ready = () => evaluate(`document.querySelector('bp-agility')?.readOnly === false
    && !!customElements.get('ui-select')`);
  await until(() => ready().catch(() => false), Boolean);

  const words = () => evaluate(`(() => {
    const line = document.querySelector('${SUMMARY}');
    const selection = getSelection();
    selection.selectAllChildren(line);
    const selected = selection.toString();
    selection.removeAllRanges();
    return [document.querySelector('${PARAGRAPH}').innerText, selected, line.innerText];
  })()`);
  await click(PARAGRAPH);
  deepEqual((await words()).slice(0, 2), [STORED, `${STORED} ↔ Unbound`]);

  for (const [label, text] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
    await evaluate(`document.querySelector('#field-binding input[aria-label="${label}"]').focus()`);
    await send('Input.insertText', { text });
  }
  await evaluate(`document.querySelector(${JSON.stringify(CREATE)}).scrollIntoView({ block: 'nearest' })`);
  await click(CREATE);
  const [canvas, summary, innerText] = await until(words, ([text, binding]) =>
    text === PLACEHOLDER && binding.endsWith(' ↔ doc.summary'));
  equal(summary, `${canvas} ↔ doc.summary`);
  equal(innerText, `${canvas} ↔  bound to doc.summary`);

  const { result: { objectId } } = await send('Runtime.evaluate', {
    expression: `document.querySelector('${SUMMARY}')`,
  });
  const { nodes } = await send('Accessibility.queryAXTree', { objectId, role: 'StaticText' });
  equal(nodes.filter(({ ignored }) => !ignored).map(({ name }) => name?.value).join(''),
    `${canvas} bound to doc.summary`, 'the live line exposes the displayed name to assistive tech');
});
