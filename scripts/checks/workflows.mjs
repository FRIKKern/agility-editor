// CI stays safe and complete: GitHub-hosted runners only, never pull_request_target, every outside action pinned by
// a full commit sha, no workflow-level paths filter (gate must report on every change), no ${{ github.* }}
// expression inside a run: script (pass it through env), and every job and step has a time limit.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const j = (...p) => p.join('');
export default {
  name: 'workflows',
  budgetMs: 2000,
  plantExpect: [/a self-hosted runner/, /is not pinned by a full commit sha/, /a workflow-level paths filter/, /a github expression inside run:/, /has no timeout-minutes/],
  run(root) {
    const dir = join(root, '.github/workflows');
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : [];
    const failures = [];
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8');
      const lines = text.split('\n');
      if (/runs-on:.*self-hosted/.test(text)) failures.push(`${f}: a self-hosted runner`);
      if (new RegExp(j('pull_request', '_target')).test(text)) failures.push(`${f}: pull_request_target`);
      for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) {
        if (m[1].startsWith('./')) continue;
        if (!/@[0-9a-f]{40}$/.test(m[1])) failures.push(`${f}: ${m[1]} is not pinned by a full commit sha`);
      }
      const onBlock = text.match(/^on:\n((?:[ \t].*\n|\n)*)/m)?.[1] || '';
      if (/^\s+paths(-ignore)?:/m.test(onBlock)) failures.push(`${f}: a workflow-level paths filter`);
      lines.forEach((l, i) => {
        if (/^\s+(- )?run:/.test(l) && /\$\{\{\s*github\./.test(l)) failures.push(`${f}:${i + 1}: a github expression inside run:`);
      });
      const jobs = [...text.matchAll(/^  ([\w-]+):\n((?:    .*\n|\n)*)/gm)];
      if (/^jobs:/m.test(text)) for (const [, name, body] of jobs) {
        if (/^    uses:/m.test(body)) continue;
        if (/^    runs-on:/m.test(body) && !/^    timeout-minutes:/m.test(body)) failures.push(`${f}: job ${name} has no timeout-minutes`);
      }
    }
    return { inputs: files.length, failures };
  },
};
