// Rule 7 applies to one PR, not the merged tree. The full-history plan job supplies git diff --no-renames
// --name-only -z so a move counts at both ends and a newline inside a name cannot invent or hide a path.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkPaths(data) {
  const paths = data.split('\0');
  if (paths.pop() !== '' || !paths.length || paths.includes('')) {
    return { inputs: 0, failures: ['expected a nonempty NUL-terminated PR path list'] };
  }
  const touches = (dir) => paths.some((p) => p.startsWith(dir));
  const failures = touches('src/') && touches('judge/') ? ['split src/ and judge/ changes into separate PRs'] : [];
  return { inputs: paths.length, failures };
}

export default {
  name: 'pr-scope',
  budgetMs: 2000,
  emptyOk: 'outside the PR plan job there may be no PR diff to inspect',
  plantExpect: [/split src\/ and judge\/ changes/],
  run(root) {
    const file = root === process.env.AGILITY_ROOT ? process.env.AGILITY_PR_PATHS : join(root, 'changed.z');
    if (file === undefined) return { inputs: 0, failures: [] };
    return checkPaths(readFileSync(file, 'utf8'));
  },
};
