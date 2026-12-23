import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

// The Undo steps a tab keeps across reloads cannot come back when the page changed outside the tab: another tab or
// window saved an edit, or the editor’s server started over. A reload then says so once, in the status line's plain
// colour, and leaves focus where a plain load leaves it. Pressing Reset says only what Reset did; the error line stays
// empty in every case. With AGILITY_EVIDENCE_DIR set it runs at 1440x900 and 390x844 in both schemes and saves
// <what>-<width>-<scheme>.png there.
const DIR = process.env.AGILITY_EVIDENCE_DIR;
const SIZES = [[1440, 900], [390, 844]];
const RUNS = DIR ? SIZES.flatMap((size) => ['light', 'dark'].map((scheme) => [...size, scheme]))
  : [[1440, 900, 'light'], [390, 844, 'dark']];
const NOTE = 'Undo starts over: the page was changed outside this tab since your last edit here.';
// Every text either line shows, in order, as a screen reader's live region would announce it.
const RECORD = `
  window.said = [];
  const last = {};
  new MutationObserver(() => {
    for (const id of ['draft-error', 'reset-status']) {
      const text = document.getElementById(id)?.textContent ?? '';
      if (text === (last[id] ?? '')) continue;
      last[id] = text;
      if (text) said.push(id + ': ' + text);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
`;

test('a reload after an outside change notes it once, and Reset adds no error', {
  skip: !findChrome(), timeout: 240000,
}, async (t) => {
  const chromePort = await freePort();
  let pid, tab, server;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(chromePort, pid); } finally { await server?.close(); }
    }
  });
  pid = await startTestChrome(t, chromePort);
  tab = await openTab(chromePort, { timeoutMs: 10000 });
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
  const wait = async (expression) => {
    for (let i = 0; i < 200; i++) {
      if (await evaluate(expression)) return;
      await new Promise((done) => setTimeout(done, 40));
    }
    assert.fail(`Waiting for ${expression}`);
  };
  const ready = (rev) => wait(`document.readyState === 'complete' && !!customElements.get('ui-dialog')
    && document.querySelector('bp-agility')?.readOnly === false
    && document.querySelector('bp-agility').rev === '${rev}'`);
  const load = async (rev, url) => {
    const before = await evaluate('performance.timeOrigin');
    if (url) assert.equal((await send('Page.navigate', { url })).errorText, undefined);
    else await send('Page.reload');
    await wait(`performance.timeOrigin !== ${before}`);
    await ready(rev);
    await evaluate('document.fonts.ready');
  };
  const text = (id) => evaluate(`document.getElementById('${id}').textContent`);
  const focused = () => evaluate("document.activeElement?.id || document.activeElement?.localName || ''");
  const edit = async (heading, rev) => {
    const op = JSON.stringify({ op: 'patch-block', id: 'h1', set: { heading } });
    assert.equal(await evaluate(`document.querySelector('bp-agility').apply(${op}, 'Rename heading')`), true);
    await ready(rev);
  };

  for (const [width, height, scheme] of RUNS) {
    const port = await freePort();
    server = await startDevServer(port);
    const api = (path, init = undefined) => fetch(new URL(path, server.url), init);
    const shot = async (what, selector) => {
      if (!DIR) return;
      await evaluate(`document.querySelector('${selector}').scrollIntoView({ block: 'center' })`);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `${what}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
    };
    // The note is information: the page is already the newer one, and nothing on it needs doing.
    const noted = async (what, focus) => {
      assert.equal(await text('draft-error'), '', `${what}: the error line stays empty`);
      assert.deepEqual(await evaluate('said'), [`reset-status: ${NOTE}`], `${what}: said once, as a status`);
      assert.equal(await focused(), focus, `${what}: focus is where a plain load leaves it`);
      assert.equal(await evaluate(`getComputedStyle(document.getElementById('reset-status')).color
        === getComputedStyle(document.querySelector('main')).color`), true, `${what}: in the page's text colour`);
      assert.equal(await evaluate('document.querySelector("bp-agility").undo()'), false, `${what}: Undo starts over`);
      await shot(what, '#reset-status');
    };
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await load('1', server.url);
    await edit('Kept heading', '2');
    await load('2');
    assert.deepEqual(await evaluate('said'), [], 'a plain reload keeps Undo and says nothing');
    const focus = await focused();

    // Another tab or window saves an edit after this tab's last one.
    const { section, fields, rev } = await (await api('/api/draft')).json();
    section.blocks[0].heading = 'Edited in another tab';
    const put = await api('/api/draft', { method: 'PUT', body: JSON.stringify({ section, fields, rev }) });
    assert.equal(put.status, 200);
    await load('3');
    await noted('another-tab', focus);

    // The editor’s server starts over on the same address, so the page is its starting page again.
    await edit('Before the restart', '4');
    await server.close();
    server = await startDevServer(port);
    await load('1');
    await noted('restarted', focus);

    // Reset in More: its own status line says what happened, and nothing is added in the error colour.
    await edit('Before Reset', '2');
    await resetPage(evaluate, click);
    await wait("document.getElementById('reset-status').textContent.startsWith('The page is back')");
    await ready('3');
    assert.equal(await text('draft-error'), '', 'Reset is not an error');
    const said = await evaluate('said');
    const errors = said.filter((line) => line.startsWith('draft-error') && !/(Saving|Resetting)…$/.test(line));
    assert.deepEqual(errors, []);
    await shot('reset', '#reset-status');
    await server.close();
    server = undefined;
  }
});
