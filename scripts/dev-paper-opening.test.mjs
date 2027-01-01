// In Chrome: a page that never opens is still found, and the red line says which step it stood on. In the Paper app the
// author is told when a file of the editor's is lost or stops, instead of reading "Opening…" for ever.
import { equal, match, ok, rejects } from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { author } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const FILE = '/element/sdk.js', TOLD = 'The editor didn’t open\\. Reload this page to try again\\.';
/** What is wrong, with which page, and what the red line says. Each takes the 30 seconds a page gets.
 * @type {[string, 'app' | 'page', any, RegExp][]} */
const WRONG = [
  ['a lost file', 'app', { lost: [FILE] },
    new RegExp(`^the page does not open: ${TOLD}.* lost: \\S*${FILE} net::ERR_\\w+.* broken: \\S*${FILE} \\(cut`)],
  ['a file without an answer', 'app', { held: [FILE] },
    new RegExp(`^the page does not open: Opening….* no answer: \\S*${FILE}.* not answered: \\S*${FILE}`)],
  ['a file that stops', 'app', { files: [['sdk.js', 'let nextPanel = 0;', 'throw new Error("No.");']] },
    new RegExp(`^the page does not open: ${TOLD}.* threw: Error: No\\..* answered all it was asked for$`)],
  ['Agility’s own page, a lost file', 'page', { lost: ['/element/standalone.js'] },
    /^the page does not open: .* lost: \S*standalone\.js net::ERR_\w+/],
];

test('a page that never opens is found, with the step it stood on', { skip: !findChrome(), timeout: 240000 },
  async (t) => {
    const port = await freePort();
    ok(await startTestChrome(t, port));
    // The whole page opens first, so that what follows is the fault's and not the machine's.
    const a = await author(port, 'app');
    match(await a.said(), /Ready$/);
    await a.close();
    await Promise.all(WRONG.map(([name, at, broken, red]) => rejects(
      author(port, at, { broken }).then((page) => page.close()), (/** @type {Error} */ error) => {
        match(error.message, red, name);
        return true;
      }, name)));
  });

// Cases one after another share a browser. The next one's server may get the port of one before it, and was then given
// the scripts that Chrome kept from there: the app ran the page's.
test('a case starts with no file that Chrome kept from the one before', { skip: !findChrome(), timeout: 120000 },
  async (t) => {
    const port = await freePort();
    let asked = 0;
    const server = createServer((req, res) => {
      if (req.url === '/kept.js') asked++;
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'max-age=3600' }).end('1;');
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
    t.after(() => { server.closeAllConnections(); server.close(); });
    ok(await startTestChrome(t, port));
    const { send, evaluate } = await openTab(port);
    const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`;
    await send('Page.navigate', { url });
    await until(() => evaluate(`document.readyState === 'complete' && location.href === '${url}'`), url);
    const ask = () => evaluate(`fetch('/kept.js').then((res) => res.text())`);
    await ask();
    await ask();
    equal(asked, 1, 'Chrome keeps it');
    const a = await author(port, 'app');
    await a.close();
    await ask();
    equal(asked, 2, 'and a new case empties that');
  });
