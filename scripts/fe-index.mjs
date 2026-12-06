// Writes fe/index.json from a fluid-editor checkout: the pinned sha, its code paths, and the ids, titles, areas
// and states of its parity items, plus the ids of its traces, decisions and journeys. Ids only: no recorded content.
//   node scripts/fe-index.mjs <fluid-editor checkout> [--out fe/index.json]
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { thirdParty } from './checks/no-third-party.mjs';

const fe = process.argv[2];
if (!fe || !existsSync(join(fe, 'parity/items.json'))) { console.error('usage: fe-index.mjs <fluid-editor checkout>'); process.exit(2); }
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'fe/index.json';
// A title keeps its words only: every code span (selectors, attributes, file names) and every colour value goes, and
// a title with anything recorded left is withheld.
function clean(title) {
  const t = String(title || '').replace(/`[^`]*`/g, '').replace(/#[0-9a-fA-F]{3,8}\b/g, '').replace(/"[^"]*"/g, '').replace(/\(\s*\)/g, '')
    .replace(/\s+([,.;:])/g, '$1').replace(/\s+/g, ' ').trim();
  return thirdParty(t).length || /\bdata-[a-z-]+|\bis-[a-z]+-[a-z-]+/.test(t) ? '(title withheld: it names recorded material)' : t;
}
const git = (...a) => execFileSync('git', ['-C', fe, ...a], { encoding: 'utf8' }).trim();
const sha = git('rev-parse', 'HEAD');
// Paths: an allowlist, not a denylist. Editor modules under app/src (not the recorded page data) and the scripts the
// blueprint's port list names. Anything else, including tooling that reads the captured fixtures, stays out.
const PORTABLE = new Set(['scripts/lib/case-files.mjs', 'scripts/ci-checks.mjs', 'scripts/check-app-modules.mjs',
  'scripts/check-names.mjs', 'scripts/lib/trace.mjs', 'scripts/check-items.mjs', 'scripts/check-fresh.mjs',
  'scripts/check-claims.mjs', 'scripts/ci-count.mjs', 'scripts/replay.mjs', 'scripts/box-diff.mjs',
  'scripts/lib/trace-model.mjs', 'scripts/lib/chrome.mjs', 'scripts/lib/cpu-throttle.mjs', 'scripts/lib/cdp-run.mjs',
  'scripts/serve.mjs', 'scripts/lib/keys-reach.mjs']);
const paths = git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'app/src', 'scripts').split('\n')
  .filter((p) => (/^app\/src\/[^/]+\.js$/.test(p) && !/demo-data\.js$/.test(p)) || PORTABLE.has(p));
const items = JSON.parse(readFileSync(join(fe, 'parity/items.json'), 'utf8'))
  .map(({ id, title, area, milestone, status }) => ({ id, title: clean(title), area, milestone, status }));
const ids = (dir, re) => (existsSync(join(fe, dir)) ? readdirSync(join(fe, dir)).map((f) => f.match(re)?.[1]).filter(Boolean).sort() : []);
const traces = ids('traces', /^(T\d{4})-.*\.json$/);
const decisions = ids('docs/decisions', /^(\d{4})-.*\.md$/);
const journeys = [...new Set([...readFileSync(join(fe, 'JOURNEYS.md'), 'utf8').matchAll(/\bJ(\d{2})\b/g)].map((m) => `J${m[1]}`))].sort();
if (!paths.length || !items.length) { console.error('fe-index: read nothing (an empty corpus fails)'); process.exit(1); }
const index = { repo: 'FRIKKern/fluid-editor', sha, paths, items, traces, decisions, journeys };
writeFileSync(out, JSON.stringify(index, null, 1) + '\n');
console.log(`fe-index: ${sha.slice(0, 9)}: ${paths.length} paths, ${items.length} items, ${traces.length} traces, ${decisions.length} decisions, ${journeys.length} journeys`);
