// The wait for the public pack while GitHub is down. No network and no real waiting: the test hands `read` its pauses.
import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { read } from './m5-pack.mjs';

const PATH = 'goldens/stamp.json';

/** GitHub answers 503 until `back` ms of pauses have gone. @param {import('node:test').TestContext} t */
function github(t, back) {
  const dir = process.env.PORTABLE_DOC_DIR;
  delete process.env.PORTABLE_DOC_DIR;
  t.after(() => { if (dir !== undefined) process.env.PORTABLE_DOC_DIR = dir; });
  const seen = { waited: 0, asked: 0 };
  t.mock.method(globalThis, 'fetch', async () => {
    seen.asked += 1;
    return seen.waited < back ? new Response('', { status: 503 }) : new Response('the pack');
  });
  return { seen, wait: async (ms) => { seen.waited += ms; } };
}

test('a file is read when GitHub is back after 80 seconds', async (t) => {
  const { seen, wait } = github(t, 80000);
  equal((await read(PATH, wait)).toString(), 'the pack');
  deepEqual(seen, { waited: 90000, asked: 6 });
});

test('when GitHub never comes back it is red after 90 seconds of waiting, and says so', async (t) => {
  const { seen, wait } = github(t, Infinity);
  await rejects(read(PATH, wait), { message: `${PATH} could not be read from GitHub in 6 tries, with 90 seconds of `
    + `waiting between them. The last one: ${PATH} HTTP 503. No block was compared. `
    + 'Run it again when GitHub answers.' });
  deepEqual(seen, { waited: 90000, asked: 6 });
});
