// The author trial, lab for O1-AG-READY-COLUMNS-01: plays stories against the editor's own dev server, on main and
// on what it will be today in one job, and saves a picture after every step in trial-out/. It judges nothing: a person reads
// the pictures. A story that cannot go on takes one last picture and the run goes on with the next.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { freePort } from '../lib/chrome.mjs';
import { author } from './author.mjs';
import { stories } from './visits.mjs';
import { makePictures } from './sources.mjs';
import { openTab } from './tab.mjs';
import { trees } from './trees.mjs';

const out = resolve('trial-out');
await mkdir(out, { recursive: true });
const sites = await trees();
let played = 0, stopped = 0;
// The tree's own way to start Chrome: at a desk it has a mouse, on a phone it has none.
const chrome = await import(resolve(sites.now.dir, 'scripts/lib/chrome.mjs'));
let files;
for (const desk of [true, false]) {
  const mine = Object.entries(stories).filter(([, { width }]) => (width >= 600) === desk);
  if (!mine.length) continue;
  const port = await freePort(), pid = await chrome.startChrome(port, { mouse: desk });
  try {
    if (!files) {
      const made = await openTab(port, console.log);
      ({ files } = await makePictures(made, out));
      await made.close();
    }
    for (const [name, { on = ['now'], width, play }] of mine) for (const site of on) {
      const server = await sites[site].startDevServer(0);
      const me = await author({ port, url: server.url, out, name: `${name}.${site}`, width, files });
      played++;
      try { await play(me, { site, url: server.url, out }); } catch (error) {
        stopped++;
        await me.log(`STOPPED: ${error.stack}`);
        await me.see('stopped').catch(() => {});
      } finally {
        me.tab.state.leave = true;
        await me.tab.send('Page.navigate', { url: 'about:blank' }).catch(() => {});
        await me.close();
        await Promise.race([server.close(), pause(3000)]);
      }
    }
  } finally { await chrome.stopOwnedChrome(port, pid); }
}
// The branch's own browser tests that touch the bar, three files at a time, in its own tree.
import { both, tests, words } from './tests.mjs';
if (words) await new Promise((done) => {
  const log = createWriteStream(resolve(out, 'words.txt'));
  const run = spawn(process.execPath, ['scripts/text-owner.mjs', '--known'],
    { cwd: sites.now.dir, env: { ...process.env, CI: '1', AGILITY_EVIDENCE_DIR: resolve(out, 'words') } });
  run.stdout.pipe(log); run.stderr.pipe(log);
  run.on('close', (code) => { console.log(`the words ended with ${code}`); if (code) stopped++; done(); });
});
for (const [name, { dir }] of Object.entries(sites).filter(([name]) => (name === 'now' ? tests : both).length)) await new Promise((done) => {
  const log = createWriteStream(resolve(out, name === 'now' ? 'tests.txt' : `tests-${name}.txt`));
  const run = spawn(process.execPath, ['--test', '--test-concurrency=3', '--test-reporter=spec', ...(name === 'now' ? tests : both)],
    { cwd: dir, env: { ...process.env, CI: '1', AGILITY_EVIDENCE_DIR: resolve(out, name === 'now' ? 'pictures' : `pictures-${name}`) } });
  run.stdout.pipe(log); run.stderr.pipe(log);
  run.on('close', (code) => { console.log(`the tests of ${name} ended with ${code}`); if (code) stopped++; done(); });
});
console.log(`${played} stories played, ${stopped} stopped early`);
process.exit(stopped ? 1 : 0);
