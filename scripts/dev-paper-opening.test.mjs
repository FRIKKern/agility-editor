// In Chrome: a page that never opens is still found, and the red line says which step it stood on. In the Paper app the
// author is told when a file of the editor's is lost or stops, instead of reading "Opening…" for ever.
import { match, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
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
