// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now } = await trees();
let bad = 0;
mkdirSync('trial-out', { recursive: true });
const env = { ...process.env, CI: '1' };
const go = (name, cwd, files, more = []) => { const from = Date.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...more, ...files],
    { cwd, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000, env });
  writeFileSync(`trial-out/${name}.txt`, `${stdout}${stderr}
${name} took ${Date.now() - from} ms`); bad += status ?? 1; };
const dev = (...names) => names.map((name) => `scripts/dev-${name}.test.mjs`);
go('unit', now.dir, ['src/element/writing-page-order.test.mjs', 'src/chrome/writing-page.test.mjs', 'src/element/edit-hint.test.mjs', 'test/standalone-size.test.mjs',
  'test/header-room.test.mjs', 'test/caret-stays.test.mjs', 'test/ways-out.test.mjs', 'src/chrome/panel-away.test.mjs']);
go('repo', now.dir, [resolve('scripts/author-trial/repo.mjs')]);
mkdirSync('evidence', { recursive: true });
go('edges', now.dir, dev('writing-edges', 'panel-away', 'tap-outside', 'history-reload-undo'), ['--test-concurrency=4']);
env.AGILITY_EVIDENCE_DIR = resolve('evidence');
go('pictures', now.dir, dev('writing-page'));
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
