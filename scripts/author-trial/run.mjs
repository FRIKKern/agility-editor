// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { trees } from './trees.mjs';
const { now } = await trees();
const bad = spawnSync(process.execPath, ['scripts/author-trial/sheet.mjs', 'lab', 'a,b', '1440,390', 'light', '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: 'rest,writing' } }).status;
mkdirSync('trial-out', { recursive: true });
if (existsSync('out-lab')) cpSync('out-lab', 'trial-out/lab', { recursive: true });
process.exit(bad ?? 1);
