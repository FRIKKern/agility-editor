import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { JOBS, secondsOf } from '../scripts/ci-list.mjs';
import { PLACES, seat, underWay, untilFree } from '../scripts/ci-places.mjs';

const NOW = Date.parse('2027-01-02T10:00:00Z'), NONE = Array(PLACES).fill(0);
const at = (/** @type {number} */ seconds) => new Date(NOW - seconds * 1000).toISOString();
/** A job as GitHub lists it. */
const job = (/** @type {string} */ name, /** @type {number} */ place, status = 'in_progress', started = 0) => (
  { name: `${name}, place ${place} / ${name}`, status, started_at: at(started) });
/** A whole run under way, all its jobs started so many seconds ago. */
const whole = (/** @type {number} */ started) => seat(JOBS, NONE).map(({ name, place }) => job(name, place,
  secondsOf(name) > started ? 'in_progress' : 'completed', started));

test('agility holds 24 hosted jobs at once, and a run that is alone never waits for itself', () => {
  assert.equal(PLACES, 24);
  for (const from of [0, 7, 23]) {
    const places = seat(JOBS, NONE, from).map(({ place }) => place);
    assert.equal(new Set(places).size, JOBS.length);
    assert.ok(places.every((place) => Number.isInteger(place) && place >= 1 && place <= PLACES), `${places}`);
  }
});

test('a place is free when what runs in it, and what waits for it, has ended', () => {
  const free = untilFree([
    job('tests 1 of 13', 3, 'in_progress', 100), job('checks', 3, 'pending'), job('tests 2 of 13', 5, 'completed', 400),
    job('draft tests 1 of 6', 24, 'queued'), job('tests 3 of 13', 7, 'in_progress', 4000),
    job('of another list', 8, 'pending'), job('tests 5 of 13', 25, 'pending'),
    { name: 'plan', status: 'in_progress', started_at: at(1) },
  ], secondsOf, NOW);
  const expected = { ...NONE, 2: 230 + 60, 23: 160, 6: 30, 7: 330 };
  assert.deepEqual(free, Object.values(expected));
});

test('the longest jobs take the places that are free, and the list keeps its order', () => {
  const free = untilFree(whole(60), secondsOf, NOW), seated = seat(JOBS, free);
  assert.deepEqual(seated.map(({ name }) => name), JOBS.map(({ name }) => name));
  const open = free.flatMap((left, i) => (left ? [] : [i + 1]));
  assert.ok(open.length > 0 && open.length < JOBS.length, `${open.length} free places`);
  for (const place of open) {
    const [first] = seated.filter((one) => one.place === place);
    assert.ok(first?.name.startsWith('tests '), `place ${place} has ${first?.name}`);
  }
});

test('of the long jobs of a full run that comes a minute after another, only a few wait for a long one', () => {
  const free = untilFree(whole(60), secondsOf, NOW);
  const wait = (/** @type {{ place: number }[]} */ jobs) => jobs.filter(({ place }) => free[place - 1] > 200).length;
  const long = (/** @type {{ name: string }} */ { name }) => name.startsWith('tests ');
  const all = JOBS.filter(long).length;
  assert.equal(wait(seat(JOBS, NONE).filter(long)), all, 'all of them, in the places of the run before');
  assert.ok(wait(seat(JOBS, free).filter(long)) <= 3, `${wait(seat(JOBS, free).filter(long))} of ${all}`);
});

test('the jobs of every run under way are read once, and not those of the run that asks', async () => {
  const asked = [], runs = { in_progress: [1, 2], pending: [2, 3, 9], queued: [] };
  const jobs = await underWay(async (path) => {
    asked.push(path);
    const status = /runs\?status=(\w+)/.exec(path)?.[1], id = Number(/runs\/(\d+)\/jobs/.exec(path)?.[1]);
    return status ? { workflow_runs: runs[status].map((id) => ({ id })) } : { jobs: [job('checks', id)] };
  }, 9);
  assert.deepEqual(jobs.map(({ name }) => name), [1, 2, 3].map((id) => job('checks', id).name));
  assert.equal(asked.length, 6);
});

test('the plan command takes the places GitHub says are free, and has some for all without an answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-places-')), changed = join(dir, 'changed');
  const taken = Array.from({ length: PLACES - 1 }, (_, i) => job('tests 1 of 13', i + 1, 'pending'));
  let status = 200;
  const github = createServer(({ url, headers }, answer) => {
    if (status !== 200 || headers.authorization !== 'Bearer a-token') return answer.writeHead(503).end();
    answer.end(JSON.stringify(url?.includes('/jobs') ? { jobs: taken }
      : { workflow_runs: url?.includes('status=pending') ? [{ id: 8 }] : [] }));
  }).listen(0, '127.0.0.1');
  try {
    await once(github, 'listening');
    writeFileSync(changed, 'test/ci-places.test.mjs');
    const { port } = /** @type {import('node:net').AddressInfo} */ (github.address());
    const env = { ...process.env, DRAFT: 'true', GITHUB_RUN_ID: '9', GITHUB_OUTPUT: '', GH_TOKEN: 'a-token',
      GITHUB_REPOSITORY: 'an/app', GITHUB_API_URL: `http://127.0.0.1:${port}` };
    const planned = async () => {
      const said = await promisify(execFile)(process.execPath, ['scripts/ci-list.mjs', 'plan', changed], { env });
      return { ...said, jobs: JSON.parse(said.stdout.split('\n')[0].replace('matrix=', '')).include };
    };
    const { jobs } = await planned();
    assert.ok(jobs.length > 1 && jobs.every(({ place }) => place === PLACES), JSON.stringify(jobs));
    status = 503;
    const blind = await planned();
    assert.match(blind.stderr, /chosen without knowing what runs: .* answered 503/);
    assert.equal(new Set(blind.jobs.map(({ place }) => place)).size, jobs.length);
  } finally { github.close(); rmSync(dir, { recursive: true }); }
});
