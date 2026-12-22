// The author trial (O1-AG-AUTHOR-TRIAL-01): plays the stories in now.mjs against the editor's own dev server in Chrome,
// each from a fresh server, and saves a picture after every step in trial-out/. It judges nothing: a person reads the
// pictures. A story that cannot go on takes one last picture and the run goes on with the next.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startDevServer } from '../dev.mjs';
import { freePort, startChrome, stopOwnedChrome } from '../lib/chrome.mjs';
import { author } from './author.mjs';
import { stories } from './now.mjs';
import { makePictures } from './sources.mjs';
import { openTab } from './tab.mjs';

const out = resolve('trial-out');
await mkdir(out, { recursive: true });
const names = Object.keys(stories);
if (!names.length) throw new Error('no stories to play');
const port = await freePort();
const pid = await startChrome(port);
let stopped = 0;
try {
  const desk = await openTab(port, console.log);
  const { files, said } = await makePictures(desk, out);
  console.log(said);
  await desk.close();
  for (const name of names) {
    const { width, play } = stories[name];
    const server = await startDevServer(0);
    const me = await author({ port, url: server.url, out, name, width, files });
    try { await play(me); } catch (error) {
      stopped++;
      await me.log(`STOPPED: ${error.stack}`);
      await me.see('stopped').catch(() => {});
    } finally { await me.close(); await server.close(); }
  }
} finally { await stopOwnedChrome(port, pid); }
console.log(`${names.length} stories played, ${stopped} stopped early`);
process.exit(stopped ? 1 : 0);
