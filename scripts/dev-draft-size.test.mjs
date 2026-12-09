import { deepEqual, equal } from 'node:assert/strict';
import test from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

test('Chrome reports draft size errors and a refused edit preserves undo and redo', {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const server = await startDevServer(0);
  t.after(() => server.close());
  const port = await freePort();
  equal(await chromeUp(port), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); }
  });
  pid = await startChrome(port);
  tab = await openTab(port);
  const { send, evaluate } = tab;
  const draftUrl = new URL('/api/draft', server.url);
  const stored = () => fetch(draftUrl).then((response) => response.json());

  const section = createM1Page();
  const figure = section.blocks.find(({ id }) => id === 'img');
  section.blocks.push({ ...figure, id: 'other', src: 'data:image/png;base64,' + 'A'.repeat(600 * 1024) });
  equal((await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(section) })).status, 200);

  await send('Page.enable');
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await evaluate(`window.whenReady = () => new Promise((done) => {
    const check = () => {
      const editor = document.querySelector('bp-agility');
      if (editor?.readOnly !== false) return;
      observer.disconnect();
      done();
    };
    const observer = new MutationObserver(check);
    observer.observe(document, { subtree: true, childList: true, attributeFilter: ['readonly'] });
    check();
  }); whenReady()`);
  await evaluate(`(() => {
    window.editor = document.querySelector('bp-agility');
    window.writes = [];
    window.patch = (id, set) => editor.apply({ op: 'patch-block', id, set });
    const send = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== '/api/draft' || init?.method !== 'PUT') return send(url, init);
      const attempt = { bytes: init.body.length };
      writes.push(attempt);
      if (window.oversizeNext) {
        window.oversizeNext = false;
        init.body = init.body.padEnd(2 * 1024 * 1024, ' ');
        attempt.bytes = init.body.length;
      }
      const response = await send(url, init);
      attempt.status = response.status;
      return response;
    };
  })()`);
  const ready = () => evaluate('whenReady()');
  const heading = () => evaluate('editor.section.blocks[0].heading');
  const error = () => evaluate("document.querySelector('#draft-error').textContent");
  for (const value of ['First edit', 'Second edit']) {
    equal(await evaluate(`patch('h1', { heading: ${JSON.stringify(value)} })`), true);
    await ready();
  }
  equal(await evaluate('editor.undo()'), true);
  await ready();
  equal(await heading(), 'First edit');
  const saved = await stored();

  // Each embedded image fits on its own. Together they would exceed the draft's budget.
  const writesBefore = await evaluate('writes.length');
  await evaluate(`patch('img', { src: 'DATA:image/png;base64,' + 'A'.repeat(460 * 1024) })`);
  await ready();
  equal(await error(), 'This embedded image would exceed the 1 MiB draft limit. Use a smaller or hosted image.');
  equal(await evaluate('writes.length'), writesBefore);
  equal(await evaluate("editor.section.blocks.find(({ id }) => id === 'img').src"), figure.src);
  equal(await evaluate('editor.canRedo()'), true);
  deepEqual(await stored(), saved);

  // Chrome sends the oversized PUT itself. #draft-error must hear the server's 413, even with a full 2 MiB body.
  equal(await evaluate("window.oversizeNext = true; patch('h1', { heading: 'Refused edit' })"), true);
  await ready();
  deepEqual(await evaluate('writes.at(-1)'), { status: 413, bytes: 2 * 1024 * 1024 });
  equal(await error(), 'Draft body must be at most 1 MiB.');
  equal(await heading(), 'First edit');
  deepEqual(await stored(), saved);

  equal(await evaluate('editor.redo()'), true);
  await ready();
  equal(await heading(), 'Second edit');
  equal(await evaluate('editor.undo()'), true);
  await ready();
  equal(await heading(), 'First edit');
  equal(await evaluate('editor.undo()'), true);
  await ready();
  equal(await heading(), 'Welcome');
  equal((await stored()).section.blocks[0].heading, 'Welcome');

  equal(await evaluate(`patch('img', { src: 'data:image/png;base64,' + 'A'.repeat(32) })`), true);
  await ready();
  equal(await error(), '');
  equal((await stored()).section.blocks.find(({ id }) => id === 'img').src, 'data:image/png;base64,' + 'A'.repeat(32));
});
