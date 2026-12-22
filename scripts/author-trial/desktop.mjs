// A real drag: Chrome in a window on a virtual screen, a small window that offers a file as a file manager does, and
// the system's own mouse between them. Nothing here goes through DevTools except looking.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromeArgs, chromeUp, findChrome, freePort } from '../lib/chrome.mjs';
import { assertBrowserAllowed } from '../lib/no-browser.mjs';
import { openTab } from './tab.mjs';

const SOURCE = `import sys, gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, Gdk, GLib
uri = GLib.filename_to_uri(sys.argv[1], None)
w = Gtk.Window(type=Gtk.WindowType.TOPLEVEL); w.set_default_size(200, 200); w.move(0, 0)
b = Gtk.EventBox(); b.add(Gtk.Label(label='market-stalls.png')); w.add(b)
b.drag_source_set(Gdk.ModifierType.BUTTON1_MASK, [], Gdk.DragAction.COPY)
b.drag_source_add_uri_targets()
b.connect('drag-data-get', lambda s, c, data, i, t: (data.set_uris([uri]), print('file handed over', flush=True)))
b.connect('drag-begin', lambda *a: print('drag began', flush=True))
b.connect('drag-end', lambda *a: print('drag ended', flush=True))
b.connect('drag-failed', lambda s, c, r: print('drag refused', r.value_nick, flush=True))
w.show_all(); Gtk.main()
`;
let ready = false;
function install() {
  if (ready) return;
  const quiet = { stdio: ['ignore', 'ignore', 'inherit'] };
  execFileSync('sudo', ['apt-get', 'update', '-qq'], quiet);
  execFileSync('sudo', ['apt-get', 'install', '-y', '-qq', 'xvfb', 'xdotool', 'python3-gi', 'gir1.2-gtk-3.0',
    'imagemagick'], quiet);
  ready = true;
}

/** @param {{ url: string, dir: string, file: string, log: (line: string) => any, twice?: boolean,
 *   cases: Record<string, number[]> }} o */
export async function realDrop({ url, dir, file, log, cases, twice = false }) {
  assertBrowserAllowed();
  install();
  await mkdir(dir, { recursive: true });
  const env = { ...process.env, DISPLAY: `:${90 + Math.floor(Math.random() * 9)}`, TMPDIR: '/tmp/' };
  const mine = [];
  const start = (cmd, args, how) => { const child = spawn(cmd, args, { env, stdio: 'ignore', ...how });
    mine.push(child); return child; };
  const mouse = (...args) => execFileSync('xdotool', args.map(String), { env });
  try {
    start('Xvfb', [env.DISPLAY, '-screen', '0', '1800x1100x24']);
    await pause(1500);
    const work = mkdtempSync(join(tmpdir(), 'drag-'));
    writeFileSync(join(work, 'source.py'), SOURCE);
    const hand = start('/usr/bin/python3', ['-I', join(work, 'source.py'), file],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    hand.stdout.on('data', (d) => log(`  the file's window: ${String(d).trim().replace(/\n/g, ', ')}`));
    hand.stderr.on('data', (d) => console.error(`source: ${d}`));
    const port = await freePort();
    const args = chromeArgs(port, join(work, 'profile')).filter((a) => !/^--(headless|window-size|hide-s)/.test(a));
    start(findChrome(), [...args,
      '--no-first-run', '--window-position=300,0', '--window-size=1460,1050']);
    for (let i = 0; i < 60 && !await chromeUp(port); i++) await pause(500);
    const tabs = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
      .filter((t) => t.type === 'page').map((t) => t.url.replace(/^file:.*\//, 'file: '));
    const shot = async (tab, name) => writeFile(join(dir, `${name.replace(/\W+/g, '-')}.png`),
      Buffer.from((await tab.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    const all = [...Object.entries(cases).flatMap(([k, v]) => [[k, v, '/'],
      ...twice ? [[`${k} again`, v, '/']] : []]),
      ['in the open text', [480, 316], '/'], ['CONTROL on the live page', [720, 500], '/live']];
    for (const [said, [x, y], path] of all) {
      const tab = await openTab(port, log);
      await tab.send('Page.navigate', { url: new URL(path, url).href });
      await pause(2500);
      await tab.send('Page.bringToFront');
      const [left, top] = await tab.evaluate(
        '[screenX + (outerWidth - innerWidth) / 2, screenY + outerHeight - innerHeight]');
      const to = [Math.round(left + x), Math.round(top + y)];
      if (said === 'in the open text') {
        mouse('mousemove', ...to, 'click', '--repeat', 2, '--delay', 120, 1);
        await pause(700);
        mouse('type', '--delay', 40, 'Half a sentence');
        await pause(400);
      }
      if (!/again/.test(said)) await shot(tab, `${said} before`);
      const before = await tabs();
      mouse('mousemove', 100, 100, 'mousedown', 1);
      for (let i = 1; i <= 20; i++) {
        mouse('mousemove', Math.round(100 + (to[0] - 100) * i / 20), Math.round(100 + (to[1] - 100) * i / 20));
        await pause(40);
      }
      await pause(400);
      if (!/again/.test(said)) {
        const held = join(dir, `${said.replace(/\W+/g, '-')}-held.png`);
        try { execFileSync('import', ['-window', 'root', held], { env }); } catch { /* the page's pictures stand */ }
      }
      mouse('mouseup', 1);
      await pause(2000);
      await log(`REAL DROP ${said}: tabs before ${JSON.stringify(before)} after ${JSON.stringify(await tabs())}; `
        + `this tab ${(await tab.evaluate('location.href')).replace(/^file:.*\//, 'file: ')}`);
      if (!/again/.test(said)) await shot(tab, `${said} after`);
      await tab.close();
    }
  } finally { for (const child of mine.reverse()) child.kill('SIGKILL'); }
}
