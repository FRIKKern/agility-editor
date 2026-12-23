// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { trees } from './trees.mjs';
const { now } = await trees();
let bad = 0;
const run = (stories, name, editions, widths, schemes, more = {}) => { bad += spawnSync(process.execPath,
  ['scripts/author-trial/sheet.mjs', name, editions, widths, schemes, '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: stories, ...more } }).status ?? 1; };
run('rest,chosen,writing,scrolled', 'lab', 'a,b', '1440,900,390', 'light');
run('rest,chosen,scrolled', 'lab', 'a,b', '1440,390', 'dark');
run('wanted', 'lab', 'b', '1440', 'light');
run('passed', 'lab', 'a', '1440,390', 'light');
run('passed', 'lab', 'a', '1440', 'dark');
run('rest,chosen', 'large', 'a,b', '390', 'light', { LARGE: '1' });
run('rest,chosen', 'forced', 'a,b', '1440', 'light', { FORCED: '1' });
mkdirSync('trial-out', { recursive: true });
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
