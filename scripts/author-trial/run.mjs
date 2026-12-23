// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now, main } = await trees();
let bad = 0;
const run = (stories, name, editions, widths, schemes, more = {}) => { bad += spawnSync(process.execPath,
  ['scripts/author-trial/sheet.mjs', name, editions, widths, schemes, '5'],
  { stdio: 'inherit', env: { ...process.env, TREE: now.dir, STORIES: stories, ...more } }).status ?? 1; };
mkdirSync('trial-out', { recursive: true });
const times = [];
for (let i = 0; i < 1; i++) for (const [name, { dir }] of Object.entries({ main, look: now })) {
  const from = performance.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/check.mjs', 'no-colour'], { cwd: dir, encoding: 'utf8' });
  times.push(`${name} ${Math.round(performance.now() - from)} ms, exit ${status}: ${(stdout + stderr).trim().replace(/\s+/g, ' ').slice(0, 300)}`);
}
writeFileSync('trial-out/no-colour.txt', times.join(' | '));
// Types and the checks alone, so that a time limit is measured without tests beside it.
const repo = spawnSync(process.execPath, ['--test', '--test-reporter=spec', resolve('scripts/author-trial/repo.mjs')],
  { cwd: now.dir, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000 });
writeFileSync('trial-out/repo.txt', repo.stdout + repo.stderr);
bad += repo.status ?? 1;
const tests = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=spec', 'src/chrome/writing-page.test.mjs', 'src/chrome/writing-page-view.test.mjs',
  'src/element/edit-hint.test.mjs', 'src/chrome/inspector-sheet-hold.test.mjs', 'src/chrome/inspector-sheet-room.test.mjs',
  ...["m3-a11y-starter","m3-a11y-lamp","m3-a11y-rsvp","m3-a11y-newsletter","writing-page","edit-note-words","publish-pair","view-still","bar-undo-reach","docked-tab","tap-outside","publish-request"].map((name) => `scripts/dev-${name}.test.mjs`)],
  { cwd: now.dir, encoding: 'utf8', maxBuffer: 1e9, timeout: 430000, env: { ...process.env, CI: '1' } });
writeFileSync('trial-out/tests.txt', tests.stdout + tests.stderr);
bad += tests.status ?? 1;
for (let i = 0; i < 0; i++) { // inspector-words again: whether the size watcher's error comes back
  const one = spawnSync(process.execPath, ['--test', 'scripts/dev-inspector-words.test.mjs'], { cwd: now.dir, encoding: 'utf8', timeout: 90000, env: { ...process.env, CI: '1' } });
  writeFileSync(`trial-out/words-${i}.txt`, one.stdout + one.stderr); bad += one.status ?? 1;
}
mkdirSync('trial-out', { recursive: true });
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
