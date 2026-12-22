// The author trial, lab for O1-AG-CALM-BAR-01: plays stories against the editor's own dev server, on main and
// on what it will be today in one job, and saves a picture after every step in trial-out/. It judges nothing: a person reads
// the pictures. A story that cannot go on takes one last picture and the run goes on with the next.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { freePort, startChrome, stopOwnedChrome } from '../lib/chrome.mjs';
import { author } from './author.mjs';
import { stories } from './visits.mjs';
import { makePictures } from './sources.mjs';
import { openTab } from './tab.mjs';
import { trees } from './trees.mjs';

const out = resolve('trial-out');
await mkdir(out, { recursive: true });
const sites = await trees();
const port = await freePort();
const pid = await startChrome(port);
let played = 0, stopped = 0;
try {
  const desk = await openTab(port, console.log);
  const { files, said } = await makePictures(desk, out);
  console.log(said);
  await desk.close();
  for (const [name, { on = ['now'], width, play }] of Object.entries(stories)) for (const site of on) {
    const server = await sites[site].startDevServer(0);
    const me = await author({ port, url: server.url, out, name: `${name}.${site}`, width, files });
    played++;
    try { await play(me, { site, url: server.url, out }); } catch (error) {
      stopped++;
      await me.log(`STOPPED: ${error.stack}`);
      await me.see('stopped').catch(() => {});
    } finally {
      // Leave the page first: one with unsaved words asks before it goes, and an open tab keeps the server alive.
      me.tab.state.leave = true;
      await me.tab.send('Page.navigate', { url: 'about:blank' }).catch(() => {});
      await me.close();
      await Promise.race([server.close(), pause(3000)]);
    }
  }
} finally { await stopOwnedChrome(port, pid); }
// The branch's own browser tests that touch the bar, three files at a time, in its own tree.
import { tests, words } from './tests.mjs';
if (words) await new Promise((done) => {
  const log = createWriteStream(resolve(out, 'words.txt'));
  const run = spawn(process.execPath, ['scripts/text-owner.mjs', '--known'],
    { cwd: sites.now.dir, env: { ...process.env, CI: '1', AGILITY_EVIDENCE_DIR: resolve(out, 'words') } });
  run.stdout.pipe(log); run.stderr.pipe(log);
  run.on('close', (code) => { console.log(`the words ended with ${code}`); if (code) stopped++; done(); });
});
if (tests.length) await new Promise((done) => {
  const log = createWriteStream(resolve(out, 'tests.txt'));
  const run = spawn(process.execPath, ['--test', '--test-concurrency=3', '--test-reporter=spec', ...tests],
    { cwd: sites.now.dir, env: { ...process.env, CI: '1' } });
  run.stdout.pipe(log); run.stderr.pipe(log);
  run.on('close', (code) => { console.log(`the tests ended with ${code}`); if (code) stopped++; done(); });
});
console.log(`${played} stories played, ${stopped} stopped early`);
process.exit(stopped ? 1 : 0);
