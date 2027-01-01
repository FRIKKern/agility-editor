// main leans on a pull request's run only when that run tested the very same files. Every doubt runs everything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { lean } from '../scripts/ci-lean.mjs';
import { JOBS } from '../scripts/ci-list.mjs';
import { parse } from '../scripts/lib/yaml-subset.mjs';

const RUN = 'o/r/.github/workflows/run.yml';
const NOW = Date.parse('2026-12-23T12:00:00Z'), URL = 'https://ci/run/7';
const workflow = (/** @type {string} */ name) => parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'));

/** A merge that main can lean on; each test spoils one thing. */
function merged() {
  const jobs = [{ id: 1, name: 'plan', conclusion: 'success' },
    ...JOBS.map((j, i) => ({ id: 10 + i, name: `run (${j.name}, x... / ${j.name}`, conclusion: 'success' })),
    { id: 2, name: 'gate', conclusion: 'success' }];
  const world = {
    main: { repo: 'o/r', commit: 'c1', parent: 'c0', before: 'c0', tree: 't1', changed: ['src/a.js'] },
    pulls: [{ number: 5, merge_commit_sha: 'c1', merged_at: 'then', base: { ref: 'main' },
      head: { sha: 'h1', repo: { full_name: 'o/r' } } }],
    runs: [{ id: 7, run_number: 7, status: 'completed', conclusion: 'success', html_url: URL,
      updated_at: '2026-12-23T11:00:00Z',
      referenced_workflows: [{ path: `${RUN}@m1`, ref: 'refs/pull/5/merge', sha: 'm1' }] }],
    last: [{ conclusion: 'success' }],
    jobs, more: 0, tested: { tree: { sha: 't1' }, parents: [{ sha: 'c0' }, { sha: 'h1' }] },
    asked: /** @type {string[]} */ ([]),
  };
  const get = async (/** @type {string} */ path) => {
    world.asked.push(path);
    if (path === 'commits/c1/pulls') return world.pulls;
    if (path.startsWith('actions/workflows/pr.yml/runs?')) return { workflow_runs: world.runs };
    if (path.startsWith('actions/runs/7/jobs?')) return { jobs, total_count: jobs.length + world.more };
    if (path === 'git/commits/m1') return world.tested;
    if (path.startsWith('actions/workflows/main.yml/runs?event=push&head_sha=c0&')) {
      return { workflow_runs: world.last };
    }
    throw new Error(`${path} answered 404`);
  };
  return { world, ask: () => lean({ ...world.main, get, now: NOW }) };
}

test('main leans on the green run that tested the same tree, and says which', async () => {
  const { world, ask } = merged();
  assert.deepEqual(await ask(), { run: URL });
  assert.match(world.asked[1], /event=pull_request&head_sha=h1&/);
});

test('main leans also after a red commit, as long as that commit was run', async () => {
  const { world, ask } = merged();
  world.last[0].conclusion = 'failure';
  assert.deepEqual(await ask(), { run: URL });
});

/** @type {Record<string, [(world: ReturnType<typeof merged>['world']) => void, RegExp]>} */
const DOUBTS = {
  'another tree, as after somebody else\'s merge': [(w) => { w.main.tree = 't2'; }, /tested the tree t1, not t2/],
  'a run that does not say what it tested': [(w) => { w.runs[0].referenced_workflows = []; }, /does not say/],
  'a run that names two commits': [
    ({ runs: [run] }) => { run.referenced_workflows.push({ ...run.referenced_workflows[0], sha: 'm2' }); },
    /does not say/],
  'a run that called run.yml by the name of the pull request': [
    (w) => { w.runs[0].referenced_workflows[0].path = `${RUN}@refs/pull/5/merge`; }, /not its own run\.yml/],
  'a run that called another file': [
    (w) => { w.runs[0].referenced_workflows[0].path = 'o/r/.github/workflows/x.yml@m1'; }, /not its own run\.yml/],
  'a run that called run.yml of another repository': [
    (w) => { w.runs[0].referenced_workflows[0].path = 'x/r/.github/workflows/run.yml@m1'; }, /not its own run\.yml/],
  'a run of another pull request with the same last commit, into another branch': [
    (w) => { w.runs[0].referenced_workflows[0].ref = 'refs/pull/6/merge'; }, /is of refs\/pull\/6\/merge, not of #5/],
  'a run from before the pull request was turned to main': [(w) => { w.tested.parents[0].sha = 'b9'; }, /another main/],
  'a run on another last commit': [(w) => { w.tested.parents[1].sha = 'h9'; }, /another main/],
  'a direct push': [(w) => { w.pulls = []; }, /not the merge of one pull request/],
  'a commit that is in a pull request but not its merge': [(w) => { w.pulls[0].merge_commit_sha = 'c9'; },
    /not the merge/],
  'a pull request into another branch': [(w) => { w.pulls[0].base.ref = 'next'; }, /not the merge/],
  'a pull request from a fork': [(w) => { w.pulls[0].head.repo.full_name = 'x/r'; }, /from this repository/],
  'several commits in one push': [(w) => { w.main.before = 'b9'; }, /not one commit/],
  'a change to a workflow': [(w) => { w.main.changed.push('.github/workflows/run.yml'); }, /how CI runs/],
  'a change to the job list': [(w) => { w.main.changed.push('scripts/ci-list.mjs'); }, /how CI runs/],
  'an empty commit': [(w) => { w.main.changed = []; }, /changes no file/],
  'no run': [(w) => { w.runs = []; }, /#5 has no run/],
  'a red run': [(w) => { w.runs[0].conclusion = 'failure'; }, /is failure/],
  'a cancelled run': [(w) => { w.runs[0].conclusion = 'cancelled'; }, /is cancelled/],
  'a run that has not ended': [(w) => { Object.assign(w.runs[0], { status: 'in_progress', conclusion: null }); },
    /is in_progress/],
  'a newer run that is red': [(w) => { w.runs.push({ ...w.runs[0], id: 8, run_number: 8, conclusion: 'failure' }); },
    /is failure/],
  'a run over a day old': [(w) => { w.runs[0].updated_at = '2026-12-22T11:00:00Z'; }, /over a day old/],
  'a run without a date': [(w) => { w.runs[0].updated_at = ''; }, /over a day old/],
  'a job that was left out': [(w) => { w.jobs.splice(3, 1); }, new RegExp(`did not pass: ${JOBS[2].name}$`)],
  'a draft\'s run': [(w) => {
    w.jobs.splice(3, w.jobs.length - 3, { id: 3, name: 'run (x) / draft tests 1 of 1', conclusion: 'success' },
      { id: 2, name: 'draft, not a full run', conclusion: 'success' });
  }, /did not pass: .*, gate$/],
  'a draft\'s run of the whole list': [(w) => { w.jobs[w.jobs.length - 1].name = 'draft, not a full run'; },
    /did not pass: gate$/],
  'a job that was skipped': [(w) => { w.jobs[3].conclusion = 'skipped'; }, /did not pass/],
  'a gate that is not green': [(w) => { w.jobs[w.jobs.length - 1].conclusion = 'failure'; }, /did not pass: gate/],
  'a commit that main skipped': [(w) => { w.last[0].conclusion = 'cancelled'; }, /c0, was not run on main/],
  'a commit that has no run on main': [(w) => { w.last = []; }, /c0, was not run on main/],
  'jobs that were not all read': [(w) => { w.more = 1; }, /more jobs than were read/],
};
for (const [what, [spoil, why]] of Object.entries(DOUBTS)) {
  test(`main runs everything after ${what}`, async () => {
    const { world, ask } = merged();
    spoil(world);
    const answer = await ask();
    assert.equal(answer.run, undefined);
    assert.match(String(answer.why), why);
  });
}

test('main runs everything when GitHub does not answer, and the plan goes on', () => {
  const env = { ...process.env, GITHUB_OUTPUT: '', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'c1',
    GITHUB_API_URL: 'http://127.0.0.1:1', BEFORE: 'c0' };
  const { status, stdout } = spawnSync(process.execPath, ['scripts/ci-lean.mjs'], { encoding: 'utf8', env });
  assert.equal(status, 0);
  assert.match(stdout, /^Everything runs: /);
});

test('every job goes through run.yml, by which GitHub says what a run tested', () => {
  assert.equal(workflow('pr').jobs.run.uses, './.github/workflows/run.yml');
});

test('main skips its jobs only with a run to lean on, and its gate is green for nothing less', () => {
  const { jobs } = workflow('main');
  assert.equal(jobs.run.if, "needs.plan.outputs.lean == ''");
  assert.equal(jobs.plan.outputs.lean, '${{ steps.lean.outputs.lean }}');
  assert.equal(jobs.gate.steps[0].env.LEAN, '${{ needs.plan.outputs.lean }}');
  const gate = (PLAN, RUN, LEAN) => spawnSync('bash', ['-e', '-c', jobs.gate.steps[0].run],
    { env: { PATH: process.env.PATH, PLAN, RUN, LEAN } }).status === 0;
  assert.ok(gate('success', 'success', ''));
  assert.ok(gate('success', 'skipped', URL));
  for (const plan of ['success', 'failure', 'cancelled', 'skipped']) {
    for (const run of ['success', 'failure', 'cancelled', 'skipped']) {
      for (const lean of ['', URL]) {
        const green = plan === 'success' && run === (lean ? 'skipped' : 'success');
        assert.equal(gate(plan, run, lean), green, `${plan} ${run} ${lean}`);
      }
    }
  }
});
