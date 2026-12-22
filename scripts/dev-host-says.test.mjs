// What the console tells the developer of an app, in headless Chrome: nothing for the Paper app, which loads the
// styles and the parts, and what is missing for an editor mounted after the styles are gone.
import { deepEqual, equal, match } from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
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
  await pause(3000);
  const warned = () => evaluate(`window.warned.filter((words) => words.startsWith('Agility: this page lacks'))`);
  deepEqual(await warned(), []);
  await evaluate(`(async () => {
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) link.remove();
    const { mountAgilityEditor } = await import('@agility/editor');
    await mountAgilityEditor(document.body.appendChild(document.createElement('section')));
  })()`);
  await until(async () => (await warned()).length > 0, 'the warning');
  const [words, ...more] = await warned();
  console.log(`TOLD ${words}`);
  equal(more.length, 0);
  match(words, /lacks the layout styles .* and BarkUI’s styles, so /);
});
