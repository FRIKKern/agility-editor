import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from '../scripts/lib/yaml-subset.mjs';
import { checkPaths } from '../scripts/checks/pr-scope.mjs';

test('Rule 7 rejects both orders, including the two sides of a rename', () => {
  for (const paths of ['src/a\0judge/b\0', 'judge/a\0docs/x\0src/sub/b\0']) {
    assert.match(checkPaths(paths).failures[0], /src\/ and judge\//);
  }
});

test('only root directory prefixes count, even with unusual Git filenames', () => {
  for (const paths of ['src/file\njudge/x\0docs/judge/x\0', 'judge/é\0src-old/b\0', 'docs/a\0test/b\0']) {
    assert.deepEqual(checkPaths(paths), { inputs: 2, failures: [] });
  }
  assert.equal(checkPaths('src/line\nbreak\0judge/a\0').failures.length, 1);
});

test('a supplied empty or malformed diff fails closed', () => {
  for (const paths of ['', '\0', 'src/a\0\0', 'src/a\0judge/b']) {
    assert.ok(checkPaths(paths).failures.length);
  }
});

test('the full-history PR plan checks both rename paths before scheduling jobs', () => {
  const { jobs } = parse(readFileSync('.github/workflows/pr.yml', 'utf8'));
  const steps = jobs.plan.steps;
  assert.equal(String(steps.find((s) => s.uses?.startsWith('actions/checkout@')).with['fetch-depth']), '0');
  const check = steps.findIndex((s) => s.run?.includes('node scripts/check.mjs pr-scope'));
  assert.ok(check >= 0 && check < steps.findIndex((s) => s.id === 'plan'));
  assert.match(steps[check].run, /git diff --no-renames --name-only -z/);
  assert.match(steps[check].run, /AGILITY_PR_PATHS=/);
  assert.match(steps[check].env.PR_HEAD, /pull_request\.head\.sha/);
  assert.match(steps[check].env.BASE, /pull_request\.base\.sha/);
});

test('the runner and planner use the same path list, independent of the plant', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-scope-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'changed.z');
  const env = { ...process.env, AGILITY_PR_PATHS: file, GITHUB_OUTPUT: '' };
  const run = (...args) => spawnSync(process.execPath, args, { encoding: 'utf8', env });
  const check = () => run('scripts/check.mjs', 'pr-scope');
  assert.equal(check().status, 1, 'missing file');
  writeFileSync(file, '');
  assert.equal(check().status, 1, 'empty file');
  writeFileSync(file, 'judge/file\0src/a\0');
  const mixed = check();
  assert.equal(mixed.status, 1);
  assert.match(mixed.stderr, /split src\/ and judge\//);
  writeFileSync(file, 'docs/a\0src/b\0');
  const valid = check();
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /pr-scope \(2 inputs/);
  assert.match(run('scripts/ci-list.mjs', 'plan', file).stdout, /judge=true/);
  writeFileSync(file, 'docs/file\nsrc/b\0');
  assert.match(run('scripts/ci-list.mjs', 'plan', file).stdout, /judge=false/);
});
