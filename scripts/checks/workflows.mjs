// CI stays safe and complete. Only one YAML style is accepted, so a regex can read it without a parser: block style,
// `on:` as a bare key, jobs indented exactly 2 spaces. Rules: GitHub-hosted runners only (no "self-hosted" anywhere),
// never pull_request_target or workflow_run, every outside action pinned by a full commit sha, no paths filter
// anywhere, no ${{ github.* }} expression in a run: line or block script (pass it through env), and every job
// that runs on a runner has its own timeout-minutes.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const j = (...p) => p.join('');
/** @type {[RegExp, string][]} */
const BANNED = [[new RegExp(j('pull_request', '_target')), 'pull_request_target'], [/\bworkflow_run\b/, 'a workflow_run trigger'],
  [/self-hosted/, 'a self-hosted runner'], [/^\s+paths(-ignore)?\s*:/m, 'a paths filter']];

export function lint(text) {
  const out = [];
  const lines = text.split('\n');
  for (const [re, what] of BANNED) if (re.test(text)) out.push(what);
  if (!/^on:\s*$/m.test(text)) out.push('`on:` must be a bare block key (no inline or quoted form)');
  for (const m of text.matchAll(/uses:\s*['"]?([^\s#'"]+)/g)) {
    if (m[1].startsWith('./')) continue;
    if (!/@[0-9a-f]{40}$/.test(m[1])) out.push(`${m[1]} is not pinned by a full commit sha`);
  }
  let script = -1; // indentation of the run: key whose block script we are inside, or -1
  lines.forEach((l, i) => {
    const indent = l.match(/^ */)[0].length;
    if (script >= 0 && l.trim() && indent <= script) script = -1;
    const run = l.match(/^( *)(- )?run:\s*(.*)$/);
    const inScript = script >= 0 || Boolean(run);
    if (run && /^[|>]/.test(run[3])) script = run[1].length + (run[2] ? 2 : 0);
    if (inScript && /\$\{\{\s*github\./.test(l)) out.push(`line ${i + 1}: a github expression in a run script (pass it through env)`);
  });
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (start < 0) { out.push('no jobs: block'); return out; }
  const body = lines.slice(start + 1);
  const firstKey = body.find((l) => l.trim() && !l.trim().startsWith('#'));
  if (!firstKey || !/^ {2}[\w-]+:\s*$/.test(firstKey)) out.push('jobs must be indented exactly 2 spaces, block style');
  let job = null, jobLines = [];
  const close = () => {
    if (!job) return;
    const b = jobLines.join('\n');
    if (/^ {4}runs-on:/m.test(b) && !/^ {4}timeout-minutes:/m.test(b)) out.push(`job ${job} has no timeout-minutes`);
  };
  for (const l of body) {
    if (/^\S/.test(l)) break;
    const m = l.match(/^ {2}([\w-]+):\s*$/);
    if (m) { close(); job = m[1]; jobLines = []; } else jobLines.push(l);
  }
  close();
  return out;
}

export default {
  name: 'workflows',
  budgetMs: 2000,
  plantExpect: [/a self-hosted runner/, /is not pinned by a full commit sha/, /a paths filter/, /a github expression in a run script/,
    /has no timeout-minutes/, /`on:` must be a bare block key/, /a workflow_run trigger/, /indented exactly 2 spaces/],
  run(root) {
    const dir = join(root, '.github/workflows');
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : [];
    const failures = [];
    for (const f of files) for (const p of lint(readFileSync(join(dir, f), 'utf8'))) failures.push(`${f}: ${p}`);
    return { inputs: files.length, failures };
  },
};
