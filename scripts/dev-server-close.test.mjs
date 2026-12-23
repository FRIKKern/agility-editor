// The dev server closes, or says in time what keeps it open: a test's `after` has no limit of its own.
import { equal, rejects } from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { gate, slowly } from '../test-support/reload-reader.mjs';
import { startDevServer } from './dev.mjs';

/** A connection to the server at `url`, as a browser opens one. @param {string} url */
async function connected(url) {
  const socket = connect(Number(new URL(url).port), '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  return socket;
}

test('a dev server that is kept open says so and closes, instead of waiting for ever', { timeout: 20000 }, async () => {
  const server = await startDevServer(0), socket = await connected(server.url), gone = once(socket, 'close');
  await rejects(server.close({ waitMs: 200 }), /the dev server still had 1 connection\(s\) open 0\.2 s after/);
  await gone;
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
