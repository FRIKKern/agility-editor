// main leans on a pull request's run when that run tested exactly the files main now has: then main runs only plan and
// gate, and says which run it leans on. In every other case, and whenever anything is in doubt, main runs everything.
//   node scripts/ci-lean.mjs   in main.yml's plan job: writes lean=<the run's address>, or lean= with nothing after it
// A pull request's run does not test the pull request's last commit, but that commit merged onto main as main stood
// then: a commit GitHub makes for the run. GitHub says which one, and its tree (all its files) must be the same.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { JOBS } from './ci-list.mjs';

const DAY = 24 * 3600_000;
// A change to how CI runs is always run on main too, or by the next commit's run when its own was skipped (below).
const CI = /^(\.github\/|scripts\/ci-)/;

/** The run main can lean on, or why there is none.
 * @param {{ repo: string, commit: string, parent: string, before: string, tree: string, changed: string[],
 *   get: (path: string) => Promise<any>, now?: number }} main `parent` is the commit's first, `before` what main was
 * @returns {Promise<{ run?: string, why?: string }>} */
export async function lean({ repo, commit, parent, before, tree, changed, get, now = Date.now() }) {
  if (!parent || parent !== before) return { why: 'the push is not one commit on top of main' };
  if (!changed.length) return { why: 'the commit changes no file' };
  if (changed.some((path) => CI.test(path))) return { why: 'the commit changes how CI runs' };
  const pulls = (await get(`commits/${commit}/pulls`)).filter((p) => p.merge_commit_sha === commit && p.merged_at
    && p.base.ref === 'main' && p.head.repo?.full_name === repo);
  if (pulls.length !== 1) return { why: 'the commit is not the merge of one pull request from this repository' };
  const [pull] = pulls;
  const { workflow_runs: runs } = await get(
    `actions/workflows/pr.yml/runs?event=pull_request&head_sha=${pull.head.sha}&per_page=100`);
  const run = runs.sort((a, b) => b.run_number - a.run_number)[0];
  if (!run) return { why: `#${pull.number} has no run` };
  const why = (/** @type {string} */ text) => ({ why: `${run.html_url} ${text}` });
  if (run.status !== 'completed' || run.conclusion !== 'success') return why(`is ${run.conclusion ?? run.status}`);
  if (!(now - Date.parse(run.updated_at) < DAY)) return why('is over a day old');
  const { jobs, total_count: total } = await get(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
  if (jobs.length !== total) return why('has more jobs than were read');
  const passed = (/** @type {string} */ name) => {
    const found = jobs.filter((j) => j.name === name || j.name.endsWith(` / ${name}`));
    return found.length === 1 && found[0].conclusion === 'success';
  };
  const missing = ['plan', ...JOBS.map((j) => j.name), 'gate'].filter((name) => !passed(name));
  if (missing.length) return why(`did not pass: ${missing.join(', ')}`);
  // Every job is run through run.yml, and GitHub keeps from which pull request and commit it took that file. (The run's
  // own list of pull requests is empty once they are merged.) So a run for another pull request with the same last
  // commit is not taken for this one. A call of the run's own copy, by `./`, has the commit at the end of its path; one
  // by the name of a branch or a pull request has that name there, and does not count.
  const used = run.referenced_workflows ?? [], { path, ref, sha } = used[0] ?? {};
  if (!sha || used.some((w) => w.path !== path || w.ref !== ref || w.sha !== sha)) {
    return why('does not say what it tested');
  }
  if (path !== `${repo}/.github/workflows/run.yml@${sha}`) return why(`ran ${path}, not its own run.yml`);
  if (ref !== `refs/pull/${pull.number}/merge`) return why(`is of ${ref}, not of #${pull.number}`);
  const tested = await get(`git/commits/${sha}`);
  const onto = tested.parents.map((p) => p.sha);
  if (onto.length !== 2 || onto[0] !== parent || onto[1] !== pull.head.sha) return why('tested it on another main');
  if (tested.tree.sha !== tree) return why(`tested the tree ${tested.tree.sha}, not ${tree}`);
  // Main skips to the newest push (the concurrency group in main.yml). The run after a skipped commit runs everything.
  const { workflow_runs: [last] } = await get(
    `actions/workflows/main.yml/runs?event=push&head_sha=${parent}&per_page=1`);
  if (!last || last.conclusion === 'cancelled') return { why: `the commit before, ${parent}, was not run on main` };
  return { run: run.html_url };
}

if (process.argv[1]?.endsWith('ci-lean.mjs')) {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: commit, GITHUB_API_URL: api, GITHUB_OUTPUT, BEFORE } = process.env;
  const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const get = async (/** @type {string} */ path) => {
    const answer = await fetch(`${api}/repos/${repo}/${path}`, { signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json' } });
    if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
    return answer.json();
  };
  let found;
  try {
    found = await lean({ repo, commit, before: BEFORE, get, parent: git('rev-parse', 'HEAD^1'),
      tree: git('rev-parse', 'HEAD^{tree}'),
      changed: git('diff', '--no-renames', '--name-only', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean) });
  } catch (error) { found = { why: `no sure answer: ${error.message}` }; }
  console.log(found.run ? `The same files passed every job in ${found.run}: only plan and gate run here.`
    : `Everything runs: ${found.why}.`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `lean=${found.run ?? ''}\n`);
}
