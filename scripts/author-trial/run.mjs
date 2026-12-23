// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now } = await trees();
let bad = 0;
const run = (stories, name, editions, widths, schemes, more = {}) => { bad += spawnSync(process.execPath,
  ['scripts/author-trial/sheet.mjs', name, editions, widths, schemes, '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: stories, ...more } }).status ?? 1; };
run('press,writing', 'lab', 'b', '390', 'light');
run('press,writing', 'large', 'b', '390', 'light', { LARGE: '1' });
mkdirSync('trial-out', { recursive: true });
const tests = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=spec', resolve('scripts/author-trial/repo.mjs'),
  ...["writing-page",
  "check-done",
  "large-text",
  "tap-outside",
  "canvas-text-phone",
  "edit-note-words",
  "inspector-edges",
  "inspector-reach",
  "keep-the-look",
  "drop-where-shown",
  "note-place",
  "note-standing",
  "first-save-stays-put"].map((name) => `scripts/dev-${name}.test.mjs`)],
  { cwd: now.dir, encoding: 'utf8', maxBuffer: 1e9, timeout: 460000, env: { ...process.env, CI: '1' } });
writeFileSync('trial-out/tests.txt', tests.stdout + tests.stderr);
bad += tests.status ?? 1;
mkdirSync('trial-out', { recursive: true });
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
