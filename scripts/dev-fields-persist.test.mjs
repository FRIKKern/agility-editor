import { deepEqual, equal, fail } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PANEL = '#field-binding';
const SUMMARY = `${PANEL} [data-slot=agility-current-binding]`;
const FIELD = `${PANEL} ui-select[aria-label="Document field"]`;
/** What is seen of it: the select itself has no box to bring into view. */
const TRIGGER = `${PANEL} [data-slot="select-trigger"][aria-label="Document field"]`;
const BUTTON = (label) => `${PANEL} ui-button[aria-label="${label}"] [data-slot=button]`;
const HEADLINE = { name: 'headline', title: 'Headline', type: 'string' };

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('a field made with "Add field and fill this block" is still the document\'s after a reload', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const server = await startDevServer(0);
  const port = await freePort();
  equal(await chromeUp(port), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const api = (path) => fetch(new URL(path, server.url)).then((res) => res.json());
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  async function open() {
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete' && !!customElements.get('ui-select')
      && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
  }
  // What the panel offers for the selected block: the Document field choices, whether the list is open to pick
  // from, the chosen field, and the binding line.
  const panel = () => evaluate(`(() => {
    const select = document.querySelector(${JSON.stringify(FIELD)});
    return { fields: (select.items ?? []).map(({ label }) => label), disabled: select.hasAttribute('disabled'),
      value: select.value, summary: document.querySelector(${JSON.stringify(SUMMARY)}).innerText };
  })()`);
  // The page goes on to the window's end, so the panel is below it: scroll there, and back to a block.
  const bring = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})
    .scrollIntoView({ block: 'center' })`);
  const select = async (id) => {
    await bring(`[data-block-id=${id}]`);
    await pressWhenStill(tab, `[data-block-id=${id}]`);
    await tab.closeText();
    await until(() => evaluate(`document.querySelector('bp-agility').selected.join()`), (ids) => ids === id);
    // The panel comes up as the mouse goes on (src/chrome/press-rest.js).
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  };

  await open();
  await select('h1');
  for (const [label, text] of [['Field name', HEADLINE.name], ['Field title', HEADLINE.title]]) {
    await evaluate(`document.querySelector('${PANEL} input[aria-label="${label}"]').focus()`);
    await send('Input.insertText', { text });
  }
  await evaluate(`document.querySelector(${JSON.stringify(BUTTON('Add field and fill this block'))})
    .scrollIntoView({ block: 'nearest' })`);
  await pressWhenStill(tab, BUTTON('Add field and fill this block'));
  const saved = await until(() => api('/api/draft'), ({ fields }) => fields?.length === 1);
  deepEqual(saved.fields, [HEADLINE], 'the created field is saved with the draft');
  deepEqual(saved.section.blocks.find(({ id }) => id === 'h1').binding, { field: 'headline' });
  await select('p1');
  deepEqual((await panel()).fields, ['Headline']);

  await open();
  await select('p1');
  const p1 = await until(panel, ({ fields }) => fields.length > 0);
  deepEqual([p1.fields, p1.disabled], [['Headline'], false], 'after a reload the field is listed and selectable');
  await select('h1');
  const h1 = await until(panel, ({ summary }) => summary.includes('filled from Headline'));
  equal(h1.value, 'headline', 'the bound heading still shows its field');

  // Re-pick: the reloaded field binds the paragraph too, and both bindings point at a field the draft has.
  await select('p1');
  await bring(TRIGGER);
  await pressWhenStill(tab, TRIGGER);
  await click(`${FIELD} ui-select-item[value="headline"]`);
  // The taller article can put the next row below the viewport after the select closes.
  await evaluate(`document.querySelector(${JSON.stringify(BUTTON('Fill this block'))})
    .scrollIntoView({ block: 'nearest' })`);
  await pressWhenStill(tab, BUTTON('Fill this block'));
  const both = await until(() => api('/api/draft'), ({ section }) =>
    section.blocks.find(({ id }) => id === 'p1').binding?.field === 'headline');
  deepEqual(both.fields, [HEADLINE]);
});
