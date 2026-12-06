// Writes fe/index.json from a fluid-editor checkout: the pinned sha, its portable code paths, and the id, area and
// status of each parity item, plus the ids of its traces, decisions and journeys. No titles or other free text: an
// item's words live in Fluid Editor, and fe-index-shape keeps it that way.
//   node scripts/fe-index.mjs <fluid-editor checkout> [--out fe/index.json]
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const fe = process.argv[2];
if (!fe || !existsSync(join(fe, 'parity/items.json'))) {
  console.error('usage: fe-index.mjs <fluid-editor checkout>');
  process.exit(2);
}
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'fe/index.json';
const git = (...a) => execFileSync('git', ['-C', fe, ...a], { encoding: 'utf8' }).trim();
const sha = git('rev-parse', 'HEAD');
// Paths: an allowlist of exactly the files the blueprint's port list names (section 8), nothing else. Fluid Editor's
// renderer, its measured page and product data, and every tool that reads its captured fixtures stay out.
const PORTABLE = new Set([
  'scripts/lib/case-files.mjs', 'scripts/ci-checks.mjs', 'scripts/check-app-modules.mjs', 'scripts/check-names.mjs',
  'scripts/lib/trace.mjs', 'scripts/check-items.mjs', 'scripts/check-fresh.mjs', 'scripts/check-claims.mjs',
  'scripts/ci-count.mjs', 'scripts/replay.mjs', 'scripts/box-diff.mjs', 'scripts/lib/trace-model.mjs',
  'scripts/lib/chrome.mjs', 'scripts/lib/cpu-throttle.mjs', 'scripts/lib/cdp-run.mjs', 'scripts/serve.mjs',
  'scripts/lib/keys-reach.mjs',
  'app/src/editor.js', 'app/src/drag-spacing.js', 'app/src/measure-gaps.js', 'app/src/key-lift.js',
  'app/src/undo-select.js', 'app/src/step-labels.js', 'app/src/drag-axis.js', 'app/src/drag-copy.js',
  'app/src/resize-ratio.js', 'app/src/resize-mirror.js', 'app/src/drag-free.js', 'app/src/drag-across.js',
  'app/src/grid-aria.js', 'app/src/tidy-section.js', 'app/src/group-distribute.js',
]);
const tracked = new Set(git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'app/src', 'scripts').split('\n'));
const missing = [...PORTABLE].filter((p) => !tracked.has(p));
if (missing.length) { console.error(`fe-index: not in fluid-editor at HEAD: ${missing.join(', ')}`); process.exit(1); }
const paths = [...PORTABLE].sort();
const items = JSON.parse(readFileSync(join(fe, 'parity/items.json'), 'utf8'))
  .map(({ id, area, status }) => ({ id, area, status }));
const ids = (dir, re) => (existsSync(join(fe, dir))
  ? readdirSync(join(fe, dir)).map((f) => f.match(re)?.[1]).filter(Boolean).sort()
  : []);
const traces = ids('traces', /^(T\d{4})-.*\.json$/);
const decisions = ids('docs/decisions', /^(\d{4})-.*\.md$/);
const journeyText = readFileSync(join(fe, 'JOURNEYS.md'), 'utf8');
const journeys = [...new Set([...journeyText.matchAll(/\bJ(\d{2})\b/g)].map((m) => `J${m[1]}`))].sort();
if (!paths.length || !items.length) {
  console.error('fe-index: read nothing (an empty corpus fails)');
  process.exit(1);
}
const index = { repo: 'FRIKKern/fluid-editor', sha, paths, items, traces, decisions, journeys };
writeFileSync(out, JSON.stringify(index, null, 1) + '\n');
const counts = `${paths.length} paths, ${items.length} items, ${traces.length} traces`;
console.log(`fe-index: ${sha.slice(0, 9)}: ${counts}, ${decisions.length} decisions, ${journeys.length} journeys`);
