// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  // The rich canvas text alone, first and with its pictures (draft PR only). It leaves before the PR is ready.
  {
    name: 'rich writing',
    run: 'AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=3'
      + ' scripts/dev-rich-writing.test.mjs scripts/dev-link-field.test.mjs scripts/dev-rich-paste.test.mjs'
      + ' scripts/dev-rich-leave.test.mjs scripts/dev-rich-links.test.mjs'
      + ' scripts/dev-rich-after-paste.test.mjs scripts/dev-rich-paste-over.test.mjs scripts/dev-rich-holds.test.mjs'
      + ' scripts/dev-rich-open.test.mjs scripts/dev-rich-address.test.mjs'
      + ' src/element/rich-paragraph.test.mjs src/element/rich-paragraph-kept.test.mjs'
      + ' src/element/rich-paragraph-link.test.mjs src/element/rich-paragraph-panel.test.mjs'
      + ' src/element/rich-paragraph-unsaved.test.mjs src/element/rich-paragraph-aids.test.mjs'
      + ' src/element/paragraph-form-kept.test.mjs'
      + ' src/element/paper-editor-missing.test.mjs'
      + ' test/rich-paragraph-leave.test.mjs',
    minutes: 15,
  },
  // The same browser test on main's src/ must fail: main cannot do any of it.
  {
    name: 'rich writing fails on main',
    run: 'git fetch -q --depth=1 origin main && git checkout -q FETCH_HEAD -- src'
      + ' && if node --test --test-reporter=tap scripts/dev-rich-writing.test.mjs; then exit 1; fi'
      // And the tests of review round 1 on the src/ that was reviewed. The log names each one that fails there.
      + ' && git fetch -q --depth=1 origin 3f628492496b444ebfd4ed9c5ba46aeee85cdf63'
      + ' && git checkout -q FETCH_HEAD -- src && if node --test --test-reporter=tap --test-concurrency=1'
      + ' scripts/dev-rich-links.test.mjs src/element/rich-paragraph-kept.test.mjs'
      + ' src/element/paragraph-form-kept.test.mjs; then exit 1; fi',
    minutes: 8,
  },
  // Every typed character and every pasted word, on the trial file (some cases shared with its tests).
  {
    name: 'typed and pasted text',
    run: 'node --test --test-reporter=tap --test-concurrency=2 scripts/paper-editor-trial-tables.mjs'
      + ' scripts/rich-typed.mjs',
    minutes: 5,
  },
  // Who owns the author's words while the page saves, loads, undoes or changes size: red when a case is wrong that is
  // not listed in test-support/text-owner-today, or passes and is still listed.
  {
    name: 'who owns the words',
    run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known',
    minutes: 15,
  },
  {
    name: 'who owns the words, formatted box',
    run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known --box rich',
    minutes: 15,
  },
  // agility may hold 4 GitHub-hosted jobs at once, main included: pr.yml and main.yml run 2 of these at a time
  // (max-parallel: 2) and at most 2 runs go at once (held by hand; GitHub cannot cap runs without cancelling them).
  // Under that cap fewer, longer jobs finish sooner, so checks and typecheck share one job (both always run), and
  // node --test runs as six shards. In the 13 green runs up to 2026-12-22 it ran as four: 1916 to 2438 s a run in all,
  // the slowest shard 519 to 707 s, 1.14 times the mean (1.39 at worst). On a slow machine one was then stopped at the
  // 12-minute limit with nearly all its tests done. The slowest of six is about 405 s, and 565 s at worst. Five would
  // come to 680 s at worst, too near the limit.
  {
    name: 'checks',
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
  },
  { name: 'tests 1 of 6', run: 'node --test --test-shard=1/6', minutes: 12 },
  { name: 'tests 2 of 6', run: 'node --test --test-shard=2/6', minutes: 12 },
  { name: 'tests 3 of 6', run: 'node --test --test-shard=3/6', minutes: 12 },
  { name: 'tests 4 of 6', run: 'node --test --test-shard=4/6', minutes: 12 },
  { name: 'tests 5 of 6', run: 'node --test --test-shard=5/6', minutes: 12 },
  { name: 'tests 6 of 6', run: 'node --test --test-shard=6/6', minutes: 12 },
  { name: 'M2.1 trace replay', run: 'node --test scripts/m2-traces.mjs', minutes: 5 },
  { name: 'M2.3 standalone captures', run: 'node --test scripts/m2-captures.mjs', minutes: 5 },
  { name: 'Fluid section box law', run: 'node --test scripts/dev-m2-fluid.mjs', minutes: 15 },
  // M4.3: next build and astro build of both starters against a stand-in Barkpark on 127.0.0.1, pages, redirects,
  // the sitemap, a drafts preview and both refusals (scripts/m4-starters-build.mjs). Pure Node, no browser.
  {
    name: 'M4.3 starter builds',
    run: 'npm --prefix starters/next ci --ignore-scripts --no-audit --no-fund'
      + ' && npm --prefix starters/astro ci --ignore-scripts --no-audit --no-fund'
      + ' && node scripts/m4-starters-build.mjs',
    minutes: 10,
  },
];
// Paths whose change needs the browser judge on a PR (the judge arrives in a later PR; until then nothing runs it).
export const JUDGE_PATHS = [/^src\//, /^feel\//, /^judge\//];

export function plan(changed) {
  const over = JOBS.filter((j) => !(j.minutes > 0 && j.minutes <= CAP));
  if (over.length) throw new Error(`over the ${CAP}-minute cap, shard them: ${over.map((j) => j.name).join(', ')}`);
  const names = JOBS.map((j) => j.name);
  if (new Set(names).size !== names.length) throw new Error('two jobs share a name');
  const judge = changed === null ? true : changed.some((p) => JUDGE_PATHS.some((re) => re.test(p)));
  return { matrix: { include: JOBS }, judge };
}

if (process.argv[1] && process.argv[1].endsWith('ci-list.mjs') && process.argv[2] === 'plan') {
  const file = process.argv[3];
  const data = file ? readFileSync(file, 'utf8') : null;
  const changed = data === null ? null : data.split(data.includes('\0') ? '\0' : '\n').filter(Boolean);
  const { matrix, judge } = plan(changed);
  const out = `matrix=${JSON.stringify(matrix)}\njudge=${judge}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
