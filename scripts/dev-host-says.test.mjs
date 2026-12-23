// What the console tells the developer of an app, in headless Chrome: nothing for the Paper app, which loads the
// styles, and one line for two editors mounted after the styles are gone.
import { deepEqual, match } from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

test('an app with everything hears nothing, and one without the styles is told', {
  skip: !findChrome(), timeout: 60000,
}, async (t) => {
  const server = createServer(paperHandler({}));
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = await freePort();
  await startTestChrome(t, port);
  const tab = await openTab(port), { evaluate, send } = tab;
  t.after(() => tab.close());
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.warned = [];
    console.warn = (...words) => { window.warned.push(words.join(' ')); };` });
  const { port: at } = /** @type {import('node:net').AddressInfo} */ (server.address());
  await send('Page.navigate', { url: `http://127.0.0.1:${at}/` });
  await until(() => evaluate(`document.querySelector('#status')?.dataset.state === 'ready'
    && document.readyState === 'complete'`).catch(() => false), 'Paper', 30000);
  await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const warned = () => evaluate(`window.warned.filter((words) => words.startsWith('Agility: this page lacks'))`);
  // Parts that are missing are told of 2 s after the page.
  await evaluate('new Promise((done) => setTimeout(done, 2500))');
  deepEqual(await evaluate(`window.warned.filter((words) => words.startsWith('Agility:'))`), []);
  await evaluate(`(async () => {
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) link.remove();
    const { mountAgilityEditor } = await import('@agility/editor');
    for (const at of [1, 2]) await mountAgilityEditor(document.body.appendChild(document.createElement('section')));
  })()`);
  const [words, ...more] = await warned();
  console.log(`TOLD ${words}`);
  match(words, /lacks the layout styles .* and BarkUI’s styles, so /);
  deepEqual(more, [], 'two bare editors, one line');
});
