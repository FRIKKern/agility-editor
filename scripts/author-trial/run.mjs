// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now, empty } = await trees();
let bad = 0;
mkdirSync('trial-out', { recursive: true });
const env = { ...process.env, CI: '1' };
const go = (name, cwd, files, more = []) => { const from = Date.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...more, ...files],
    { cwd, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000, env });
  writeFileSync(`trial-out/${name}.txt`, `${stdout}${stderr}
${name} took ${Date.now() - from} ms`); bad += status ?? 1; };
const dev = (...names) => names.map((name) => `scripts/dev-${name}.test.mjs`);
go('panel', now.dir, dev('panel-away', 'writing-page'), ['--test-concurrency=2']);
for (const again of [1, 2, 3]) go(`tap-${again}`, empty.dir, dev('new-page'), ['--test-name-pattern=a click, a tap']);
go('empty', empty.dir, dev('panel-away'));
go('row', now.dir, dev('view-still', 'bar-undo-reach', 'docked-tab', 'publish-request', 'calm-follow', 'focus-scroll', 'note-place', 'large-text',
  'reset-undo', 'history-reload-undo', 'said-in-use', 'publish-why', 'check-says-result', 'viewport', 'first-visit', 'heading-enter', 'tap-outside',
  'edit-note-words', 'reflow-320', 'keyboard-journey'), ['--test-concurrency=4']);
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
