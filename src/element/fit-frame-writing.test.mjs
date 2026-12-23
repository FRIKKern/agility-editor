// In headless Chrome, an embedded <bp-agility> with no `frame` and 800 px of room: ready-made columns make the page
// need 984 px for Wide, and their first heading opens for typing. It stays open with the author's words, also when the
// room changes, and the page gets the layout that fits once they are written.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome, startTestChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../model/m1-page.js';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

const HEADING = 'three-columns-first-heading-1';
const STATE = `(async () => { for (let i = 0; i < 12; i++) await new Promise((done) => requestAnimationFrame(done));
  const el = document.querySelector('bp-agility'), canvas = el.querySelector('[data-slot="agility-canvas"]');
  const box = canvas.querySelector('[data-slot="agility-text"]');
  const { frame: drawn, columnLimit: limit } = canvas.dataset, writing = !!box && document.activeElement === box;
  return { frame: el.frame, drawn, limit, words: box?.value, writing,
    saved: el.section.blocks.find(({ id }) => id === '${HEADING}')?.heading };
})()`;

test('the first heading of three columns stays open where the page fits another layout', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort(), server = await startServer();
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, key } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: server.url });
  const page = createM1Page();
  page.layout.article = true;
  await evaluate(`(async () => {
    await Promise.all(['bp-agility', 'ui-segmented-control'].map((tag) => customElements.whenDefined(tag)));
    const { instantiateTemplate } = await import('/src/core/block-templates.js');
    const { insertionOps } = await import('/src/chrome/palette-insertion.js');
    const el = document.createElement('bp-agility'), button = document.createElement('div');
    button.tabIndex = 0;
    el.style.cssText = 'display: block; inline-size: 800px';
    el.section = ${JSON.stringify(page)};
    document.querySelector('main').replaceChildren(button, el);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const { section } = el, plan = instantiateTemplate('three-columns', { section, doc: {},
      schema: { type: 'page', fields: [] } });
    button.focus();
    el.apply(insertionOps(section, plan), plan.label, '${HEADING}', button);
  })()`);
  const open = { frame: 'wide', drawn: 'wide', limit: '61.5', writing: true, saved: 'Write a heading' };
  deepEqual(await evaluate(STATE), { ...open, words: 'Write a heading' });
  await send('Input.insertText', { text: 'Rowing boats' });
  await evaluate("document.querySelector('bp-agility').style.inlineSize = '500px'");
  deepEqual(await evaluate(STATE), { ...open, words: 'Rowing boats' });
  await key('Escape');
  const done = await evaluate(STATE);
  deepEqual([done.frame, done.drawn, done.writing, done.saved], ['compact', 'compact', false, 'Rowing boats']);
  equal(done.words, undefined);
});
