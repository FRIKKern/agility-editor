// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now, empty, old } = await trees();
let bad = 0;
mkdirSync('trial-out', { recursive: true });
const env = { ...process.env, CI: '1' };
const go = (name, cwd, files, more = []) => { const from = Date.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...more, ...files],
    { cwd, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000, env });
  writeFileSync(`trial-out/${name}.txt`, `${stdout}${stderr}
${name} took ${Date.now() - from} ms`); bad += status ?? 1; };
const dev = (...names) => names.map((name) => `scripts/dev-${name}.test.mjs`);
for (const [name, dir] of [['probe-old', old.dir], ['probe-new', empty.dir]]) {
  cpSync('scripts/author-trial/probe.test.mjs', `${dir}/scripts/probe.test.mjs`); go(name, dir, ['scripts/probe.test.mjs']); }
go('repo', now.dir, [resolve('scripts/author-trial/repo.mjs')]);
go('empty', empty.dir, dev('new-page', 'panel-away'), ['--test-concurrency=4']);
go('browser', now.dir, ['scripts/m3-a11y-recordings.test.mjs', ...dev('m3-a11y-starter', 'writing-page', 'panel-away', 'publish-pair')], ['--test-concurrency=4']);
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
