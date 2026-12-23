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
go('repo', now.dir, [resolve('scripts/author-trial/repo.mjs')]);
go('unit', now.dir, ['src/chrome/writing-page.test.mjs', 'src/element/writing-page-order.test.mjs', 'src/element/edit-hint.test.mjs',
  'src/chrome/inspector-sheet-hold.test.mjs', 'src/chrome/inspector-sheet-room.test.mjs', 'test/header-room.test.mjs', 'test/standalone-size.test.mjs']);
go('empty', empty.dir, dev('new-page', 'writing-page', 'panel-away'), ['--test-concurrency=4']);
go('browser', now.dir, dev('m3-a11y-starter', 'm3-a11y-lamp', 'm3-a11y-rsvp', 'm3-a11y-newsletter', 'writing-page',
  'panel-away', 'keyboard-journey', 'publish-pair', 'tap-outside', 'edit-note-words'), ['--test-concurrency=4']);
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
