// The publish panel in Paper, in a browser: the whole way by keyboard, at a phone's and a desk's width, light and dark,
// also when no answer comes.
// With AGILITY_EVIDENCE_DIR set it leaves a picture of each step.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { publishedAgain } from '../test-support/barkpark-rows.mjs';
import { publisher, savedDraft } from '../test-support/barkpark-publish.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
const WORDS = 'Our weekend guide to the coast, with the new ferry times and a longer walk along the harbour.';

/** A server with a draft that differs in words, title, a place, a field that fills a block, and a later section. */
function edited() {
  const draft = /** @type {any} */ (savedDraft(WORDS));
  draft.title = 'A weekend by the coast';
  draft.sections[1].blocks[1].text = 'Changed further down, where the canvas doesn’t show it.';
  draft.seo.metaTitle = 'Coast';
  draft.sections[0].layout.frames.wide.places.p1.area = [7, 3, 9, 14];
  draft.fields = [{ name: 'headline', title: 'Headline', type: 'string' }];
  draft.values = { headline: 'Welcome aboard' };
  draft.sections[0].blocks[0].binding = { field: 'headline', mode: 'text' };
  return publisher({ draft });
}

test('publish by keyboard at 390 and 1440, light and dark', { skip: !findChrome(), timeout: 120000 }, async (t) => {
  let backend = edited();
  const handler = paperHandler(env, /** @type {any} */ ((/** @type {any[]} */ ...args) =>
    /** @type {any} */ (backend.request)(...args)));
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const { port: site } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const port = await freePort();
  /** @type {any} */ let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { server.close(); server.closeAllConnections(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { evaluate, send, key } = tab;
  await send('Page.enable');
  const wait = (/** @type {string} */ condition) => evaluate(`(async () => {
    for (let frame = 0; frame < 600; frame++) {
      if (${condition}) return;
      await new Promise((done) => requestAnimationFrame(done));
    }
    throw new Error(${JSON.stringify(condition)} + ' never came: ' + document.querySelector('#publish')?.textContent);
  })()`);
  const said = "document.querySelector('#publish [role=status]').textContent";
  const focused = () => evaluate('document.activeElement.textContent');
  const shot = async (/** @type {string} */ name) => {
    // Nothing is wider than the window, and what has focus is in view with a ring.
    const wide = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    assert.ok(wide <= 0, `${name}: ${wide}px too wide`);
    const seen = await evaluate(`(() => { const { top, bottom } = document.activeElement.getBoundingClientRect();
      return bottom > 0 && top < innerHeight; })()`);
    assert.ok(seen, `${name}: focus is in view`);
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (!dir) return;
    // The whole panel, with its buttons.
    await evaluate("document.querySelector('#publish').scrollIntoView({ block: 'end' })");
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `${name}.png`), Buffer.from(data, 'base64'));
  };

  /** Opens Paper over `backend`. @param {number} width @param {string} scheme */
  async function open(width, scheme) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    assert.equal((await send('Page.navigate', { url: `http://127.0.0.1:${site}/` })).errorText, undefined);
    await wait("document.querySelector('#status')?.dataset.state === 'ready'");
    await wait("document.querySelector('#publish h2')");
  }
  /** A clean check, as a host gives it. Then focus is on the panel's first button. */
  async function checked() {
    await evaluate(`(() => { const editor = document.querySelector('bp-agility');
      editor.setProof({ status: 'pass', rev: editor.rev }); })()`);
    await wait(`${said}.startsWith('This page is saved as a draft.')`);
    await evaluate(`(() => { const status = document.querySelector('#publish [role=status]');
      status.scrollIntoView({ block: 'center' }); status.focus(); })()`);
    await key('Tab');
    assert.equal(await focused(), 'Publish…');
  }

  for (const width of [390, 1440]) {
    for (const scheme of ['light', 'dark']) {
      const name = `publish-${width}-${scheme}`;
      backend = edited();
      await open(width, scheme);
      assert.match(await evaluate(said), /^This example has no Check page/);
      await evaluate("document.querySelector('#publish').scrollIntoView({ block: 'end' })");
      await shot(`${name}-0-no-check`);
      await checked();
      await shot(`${name}-1-ready`);
      await key('Enter');
      await wait(`${said}.startsWith('Readers can see a version of this page now.')`);
      await shot(`${name}-2-step`);
      await key('Tab');
      assert.equal(await focused(), 'Publish now', name);
      await shot(`${name}-3-publish`);
      assert.equal(backend.sent().length, 0, 'nothing is published before the press');
      await key('Enter');
      await wait(`${said}.startsWith('Published.')`);
      assert.equal(await evaluate("document.activeElement.getAttribute('role')"), 'status');
      assert.equal(backend.sent().length, 1);
      assert.equal(backend.rows.published.title, 'A weekend by the coast');
      await shot(`${name}-4-published`);
    }
  }

  // No answer comes, and then somebody else publishes: it is never said that nothing was published.
  for (const width of [390, 1440]) {
    for (const scheme of ['light', 'dark']) {
      const name = `unknown-${width}-${scheme}`;
      backend = edited();
      await open(width, scheme);
      await checked();
      await key('Enter');
      await wait(`${said}.startsWith('Readers can see')`);
      backend.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => {
        if (call.kind !== 'publish') return run();
        backend.hooks.answer = null;
        throw new TypeError('Failed to fetch');
      };
      await key('Tab');
      await key('Enter');
      await wait(`${said}.startsWith('It isn’t clear whether this page was published.')`);
      await shot(`${name}-1-no-answer`);
      backend.rows.published = publishedAgain();
      await key('Tab');
      assert.equal(await focused(), 'Publish again', name);
      await key('Enter');
      await wait(`${said}.endsWith('Reload the page to see what it holds now.')`);
      assert.match(await evaluate(said), /^It isn’t clear whether this page was published\./);
      await shot(`${name}-2-changed-since`);
      assert.deepEqual([backend.sent().length, backend.rows.published._rev], [1, 'p2'], 'sent once');
    }
  }

  // What can come in the way, once in each scheme.
  for (const [width, scheme] of /** @type {[number, string][]} */ ([[390, 'dark'], [1440, 'light']])) {
    const name = `stopped-${width}-${scheme}`;
    backend = edited();
    await open(width, scheme);
    await checked();
    await key('Enter');
    await wait(`${said}.startsWith('Readers can see')`);
    backend.rows.published = publishedAgain();
    await key('Tab');
    await key('Enter');
    await wait(`${said}.includes('Someone else published')`);
    await shot(`${name}-1-outdated`);
    assert.equal(backend.rows.published._rev, 'p2', 'theirs still stands');
    backend = publisher({ version: 'in-use' });
    await open(width, scheme);
    await checked();
    await key('Enter');
    await wait(`${said}.includes('too old for publishing from Agility')`);
    await shot(`${name}-2-no-reviews`);
    assert.equal(backend.sent().length, 0);
  }
});
