// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { trees } from './trees.mjs';
const { now } = await trees();
let bad = 0;
const run = (stories, name, editions, widths, schemes, more = {}) => { bad += spawnSync(process.execPath,
  ['scripts/author-trial/sheet.mjs', name, editions, widths, schemes, '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: stories, ...more } }).status ?? 1; };
run('rest,scrolled', 'lab', 'b', '900', 'light');
run('chosen', 'lab', 'a', '1440,390', 'light');
run('rest', 'lab', 'a', '390', 'light');
run('writing', 'lab', 'b', '1440', 'light');
run('rest,chosen', 'forced', 'a,b', '1440', 'light', { FORCED: '1' });
mkdirSync('trial-out', { recursive: true });
const tests = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=spec',
  ...["bar-undo-reach",
  "calm-follow",
  "chosen-handles",
  "chosen-hold",
  "chosen-mark",
  "check-to-publish",
  "color-scheme",
  "conflict-phone",
  "empty-page",
  "error-words",
  "first-visit",
  "focus-scroll",
  "inspector-edges",
  "inspector-last-field",
  "inspector-reach",
  "inspector-short-window",
  "inspector-tall-field",
  "keep-the-look",
  "large-text",
  "left-edge",
  "link-header-layout",
  "note-place",
  "note-standing",
  "panel-stays-put",
  "place-fields",
  "preview-dock-room",
  "preview-dock-states",
  "preview-sheet-focus",
  "publish-pair",
  "publish-why",
  "reflow-320",
  "reload-at-top",
  "summary-row",
  "tap-outside",
  "undo-reset-offer",
  "view-still",
  "viewport-phone",
  "viewport"].map((name) => `scripts/dev-${name}.test.mjs`)],
  { cwd: now.dir, encoding: 'utf8', maxBuffer: 1e9, timeout: 460000, env: { ...process.env, CI: '1' } });
writeFileSync('trial-out/tests.txt', tests.stdout + tests.stderr);
bad += tests.status ?? 1;
mkdirSync('trial-out', { recursive: true });
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
