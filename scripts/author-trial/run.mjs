// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { trees } from './trees.mjs';
const { now } = await trees();
let bad = 0;
const run = (stories, name, editions, widths, schemes, more = {}) => { bad += spawnSync(process.execPath,
  ['scripts/author-trial/sheet.mjs', name, editions, widths, schemes, '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: stories, ...more } }).status ?? 1; };
run('rest', 'lab', 'a', '390', 'light');
run('rest', 'forced', 'b', '1440', 'light', { FORCED: '1' });
mkdirSync('trial-out', { recursive: true });
const tests = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=spec',
  ...["publish-pair",
  "inspector-last-field",
  "large-text",
  "reflow-320",
  "reload-at-top",
  "summary-row",
  "tap-outside",
  "undo-reset-offer",
  "view-still",
  "viewport-phone",
  "viewport",
  "docked-tab",
  "panel-add",
  "publish-focus",
  "publish-next-in-view",
  "width-tools-text",
  "first-save-stays-put",
  "canvas-text-phone",
  "standalone-journeys"].map((name) => `scripts/dev-${name}.test.mjs`)],
  { cwd: now.dir, encoding: 'utf8', maxBuffer: 1e9, timeout: 460000, env: { ...process.env, CI: '1' } });
writeFileSync('trial-out/tests.txt', tests.stdout + tests.stderr);
bad += tests.status ?? 1;
mkdirSync('trial-out', { recursive: true });
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
