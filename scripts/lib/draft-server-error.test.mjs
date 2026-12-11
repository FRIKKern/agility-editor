import { equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { startDevServer } from '../dev.mjs';
import { SERVER_FAILED, SERVER_FULL, SERVER_LOCKED, serverErrorWords } from './draft.mjs';

const failure = (/** @type {string} */ message, /** @type {string} */ code) =>
  Object.assign(new Error(message), { code });

test('a server failure is said in plain words for the author: a full disk, files it can’t write, '
  + 'anything else', () => {
  equal(serverErrorWords(failure('ENOSPC: no space left on device, write', 'ENOSPC')), SERVER_FULL);
  equal(serverErrorWords(failure('EROFS: read-only file system, open', 'EROFS')), SERVER_LOCKED);
  equal(serverErrorWords(failure('EACCES: permission denied, open', 'EACCES')), SERVER_LOCKED);
  equal(serverErrorWords(new Error('Cannot read properties of undefined')), SERVER_FAILED);
  equal(serverErrorWords(undefined), SERVER_FAILED);
  for (const words of [SERVER_FULL, SERVER_LOCKED, SERVER_FAILED]) {
    match(words, /^The editor’s server .*\. .*(again|runs it|in a moment)\.$/, 'what happened, then what to do');
    equal(/E[A-Z]{3,}|\/tmp|undefined/.test(words), false, words);
  }
});

test('the dev server answers its own failure with those words and keeps the error in its log', async (t) => {
  const chrome = process.env.CHROME;
  process.env.CHROME = process.execPath; // any binary that exists: Check page's Chrome is never started here
  t.after(() => { if (chrome === undefined) delete process.env.CHROME; else process.env.CHROME = chrome; });
  const logged = t.mock.method(console, 'error', () => {});
  const server = await startDevServer(0, async () => {
    throw failure('ENOSPC: no space left on device, write \'/tmp/agility-draft\'', 'ENOSPC');
  });
  t.after(() => server.close());
  const response = await fetch(new URL('/api/proof', server.url), { method: 'POST' });
  equal(response.status, 500);
  const { error, detail } = await response.json();
  equal(error, SERVER_FULL, 'the author reads plain words');
  match(detail, /^ENOSPC: no space left on device/, 'whoever runs the server keeps the raw error in the reply');
  match(String(logged.mock.calls[0]?.arguments[0]), /ENOSPC/, 'and in the server log');
});
