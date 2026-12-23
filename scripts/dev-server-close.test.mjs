// The dev server closes, or says in time what keeps it open: a test's `after` has no limit of its own.
<<<<<<< HEAD
import { equal, rejects } from 'node:assert/strict';
=======
import { equal, ok, rejects } from 'node:assert/strict';
>>>>>>> 9bba9436
import { once } from 'node:events';
import { connect } from 'node:net';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
<<<<<<< HEAD
=======
import { useChrome } from '../test-support/chrome-env.mjs';
>>>>>>> 9bba9436
import { gate, slowly } from '../test-support/reload-reader.mjs';
import { startDevServer } from './dev.mjs';

/** A connection to the server at `url`, as a browser opens one. @param {string} url */
async function connected(url) {
  const socket = connect(Number(new URL(url).port), '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  return socket;
}

<<<<<<< HEAD
test('a dev server that is kept open says so and closes, instead of waiting for ever', { timeout: 20000 }, async () => {
  const server = await startDevServer(0), socket = await connected(server.url), gone = once(socket, 'close');
  await rejects(server.close({ waitMs: 200 }), /the dev server still had 1 connection\(s\) open 0\.2 s after/);
  await gone;
=======
/** A dev server whose check of the page is answered when it is told to, and somebody who has asked for one.
 * @param {import('node:test').TestContext} t */
async function checking(t) {
  useChrome(t, process.execPath); // The server looks for a Chrome first. None is started.
  const answer = gate(), check = () => answer.kept.then(() => ({ ok: 'x'.repeat(4e6) }));
  const server = await startDevServer(0, /** @type {any} */ (check));
  const asked = fetch(new URL('/api/proof', server.url), { method: 'POST' });
  await pause(200);
  return { server, answer, asked };
}

test('a request without an answer is named, and the server closes', { timeout: 20000 }, async (t) => {
  const { server, asked } = await checking(t), lost = rejects(asked);
  await rejects(server.close({ waitMs: 200 }),
    /^Error: the dev server had not answered POST \/api\/proof 0\.2 s after it was told to close$/);
  await lost;
});

test('an answer that is on its way comes whole, and the server closes with it', { timeout: 20000 }, async (t) => {
  const { server, answer, asked } = await checking(t), closed = server.close({ waitMs: 5000 });
  await pause(100);
  answer.open();
  equal((await (await asked).json()).ok.length, 4e6);
  const from = performance.now();
  await closed;
  ok(performance.now() - from < 1000, 'without waiting for the connection to be given up');
});

test('connections that ask for nothing do not keep the server open', { timeout: 20000 }, async () => {
  const server = await startDevServer(0), unused = await connected(server.url), done = await connected(server.url);
  done.write('GET /api/draft HTTP/1.1\r\nHost: x\r\n\r\n');
  await once(done, 'data');
  const gone = [unused, done].map((socket) => once(socket.resume(), 'close'));
  equal(await server.close({ waitMs: 2000 }), undefined);
  await Promise.all(gone);
>>>>>>> 9bba9436
});

test('a dev server with nobody on it closes at once', { timeout: 20000 }, async () => {
  const server = await startDevServer(0);
  equal((await fetch(server.url)).status, 200);
  equal(await server.close({ waitMs: 5000 }), undefined);
});

test('a browser that leaves while its answer is held does not keep the server open', { timeout: 20000 }, async (t) => {
  const server = await startDevServer(0), page = gate();
  const url = await slowly(t, server.url, { picture: 0, page: page.kept, fails: false });
  const socket = await connected(url);
  socket.write('GET /api/draft HTTP/1.1\r\nHost: x\r\n\r\n');
  await pause(100);
  socket.destroy();
  await pause(100);
  page.open();
  await pause(100);
  equal(await server.close({ waitMs: 2000 }), undefined);
});
