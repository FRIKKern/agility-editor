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
// The Air's list for 15:00, on paper: every story once, with Linux's font.
const shoot = (stories, name, widths, schemes, more = {}) => { const from = Date.now(); const { status } = spawnSync(process.execPath, ['scripts/author-trial/sheet.mjs', name, 'b', widths, schemes, '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: stories, ...more } }); console.log(`${name} ${widths} ${schemes} ${stories}: ${status}, ${Date.now() - from} ms`); bad += status ?? 1; };
shoot('blank,writing,rest,chosen,message', 'final', '390', 'light');
shoot('blank,writing,rest,chosen,scrolled,more,first', 'final', '1440', 'light');
shoot('rest,writing', 'final', '1440,390', 'dark');
shoot('blank,writing,rest', 'final-large', '390', 'light', { LARGE: '1' });
shoot('rest,chosen,blank', 'final-forced', '1440', 'light', { FORCED: '1' });
shoot('rest', 'final', '900', 'light');
shoot('film', 'film', '1440', 'light');
for (const name of ['final', 'final-large', 'final-forced', 'film']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
