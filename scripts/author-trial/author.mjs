// The author's hands and eyes: move and click the mouse, type, paste, tap, and take a picture after each step.
// Clicks go where the words are on the screen; nothing here reaches into the editor.
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { CONTROLS, find, textAt } from './look.mjs';
import { CLIPS } from './sources.mjs';
import { openTab } from './tab.mjs';

const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, Space: 32, ArrowLeft: 37, ArrowUp: 38,
  ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
const BITS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** @param {{ port: number, url: string, out: string, name: string, width?: number, files: any }} setup */
export async function author({ port, url, out, name, width = 1440, files }) {
  const dir = join(out, name);
  await mkdir(dir, { recursive: true });
  const log = (line) => { console.log(`[${name}] ${line}`); return appendFile(join(dir, 'log.txt'), `${line}\n`); };
  const tab = await openTab(port, log);
  const { send, evaluate } = tab;
  const phone = width < 600;
  let shots = 0;
  const work = { clicks: 0, keys: 0, scrolled: 0 };
  const size = (w, h = w < 600 ? 844 : 900) => send('Emulation.setDeviceMetricsOverride',
    { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  await size(width);
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });

  const me = {
    files, log, tab, size, evaluate, work, controls: CONTROLS,
    wait: (ms) => pause(ms),
    async open(path = '/') {
      await log(`open ${path}`);
      await send('Page.navigate', { url: new URL(path, url).href });
      await pause(1500);
    },
    async reload() { await log('reload'); await send('Page.reload'); await pause(1800); },
    /** A picture, the controls on the screen, and the stored page beside it. */
    async see(what, { full = false } = {}) {
      await pause(350);
      const id = `${String(++shots).padStart(2, '0')}-${what.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
      await log(`see ${id}`);
      const { cssContentSize: all } = await send('Page.getLayoutMetrics');
      const { data } = await send('Page.captureScreenshot', full ? { format: 'png', captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: all.width, height: Math.min(all.height, 6000), scale: 1 } } : { format: 'png' });
      await writeFile(join(dir, `${id}.png`), Buffer.from(data, 'base64'));
      const stored = (await (await fetch(new URL('/api/draft', url))).text())
        .replace(/data:image[^"]+/g, (data) => `(a picture, ${data.length} characters)`);
      const { section, fields } = JSON.parse(stored);
      const say = ({ id: _id, type, ...rest }) => `${type} ${JSON.stringify(rest).slice(0, 170)}`;
      await log(`  saved: ${section.blocks.map(say).join(' | ')}${fields.length ? ` FIELDS ${JSON.stringify(fields)
        .slice(0, 300)}` : ''}`);
      await writeFile(join(dir, `${id}.txt`), `${await evaluate(CONTROLS)}\n\n--- words ---\n`
        + `${await evaluate('document.body.innerText')}\n\n--- stored page ---\n${stored.slice(0, 20000)}\n`);
    },
    async mouse(type, x, y, extra = {}) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra });
    },
    async clickAt(x, y, { times = 1, mods = 0 } = {}) {
      work.clicks += times;
      if (phone) {
        for (let i = 0; i < times; i++) {
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await pause(40);
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await pause(60);
        }
      } else {
        await me.mouse('mouseMoved', x, y);
        for (let clickCount = 1; clickCount <= times; clickCount++) {
          // A person holds the button about 60 ms and waits about 90 ms between two clicks.
          await me.mouse('mousePressed', x, y, { button: 'left', clickCount, modifiers: mods });
          await pause(60);
          await me.mouse('mouseReleased', x, y, { button: 'left', clickCount, modifiers: mods });
          if (clickCount < times) await pause(90);
        }
      }
      await pause(300);
    },
    /** Where the typing would go now, by its name: what an author sees as the blinking line. */
    async at(what) {
      await log(`${what}: typing goes to ${(await evaluate(CONTROLS)).split('\n').find((l) => l.includes('FOCUS'))
        ?? 'nothing'}`);
    },
    /** The list under History, as the author reads it. */
    async history(what) {
      const words = await evaluate(`document.body.innerText.split('\\nHistory\\n').at(-1)`);
      await log(`${what}: history says ${words.trim().split('\n').filter(Boolean).join(' / ').slice(0, 400)}`);
    },
    async where(words, how) { return evaluate(find(words, how)); },
    /** Clicks the control or text that reads `words`. Says so, and goes on, when it is not on the screen. */
    async click(words, how = {}) {
      // Finding a control may scroll the page or a menu, so look again once it has come to rest.
      const from = await evaluate('scrollY');
      if (await me.where(words, how)) await pause(250);
      let at = await me.where(words, how);
      // Something lies over it: turn the wheel there, as a person does, until it comes free.
      for (let i = 0; at?.covered && how.free && i < 8; i++) {
        await me.wheel(60, at.x, at.y - 60);
        at = await me.where(words, how);
      }
      if (!at) { await log(`NOT ON SCREEN: "${words}"`); return false; }
      await log(`click "${words}" -> "${at.name}" @${Math.round(at.x)},${Math.round(at.y)}`
        + `${at.count > 1 ? ` (1 of ${at.count})` : ''}${at.covered ? ` COVERED BY "${at.covered}"` : ''}`);
      const went = Math.round(Math.abs(await evaluate('scrollY') - from));
      if (went > 40) { work.scrolled += went; await log(`  had to scroll ${went} px to reach it`); }
      await me.clickAt(at.x + (how.dx ?? 0), at.y + (how.dy ?? 0), how);
      return true;
    },
    /** Finds words in the text by scrolling as a reader does, and clicks right before the first letter (or after). */
    async clickText(words, { times = 1, after = false, nth = 0, mods = 0 } = {}) {
      let at;
      for (let i = 0; i < 40; i++) {
        at = await evaluate(textAt(words, nth));
        if (!at) { await log(`NOT IN THE TEXT: "${words}"`); return false; }
        if (at.top > 90 && at.bottom < at.high - 60) break;
        const by = Math.max(-600, Math.min(600, at.top - at.high / 2));
        work.scrolled += Math.abs(Math.round(by));
        await me.wheel(by);
      }
      const x = after ? at.right : at.left + 1, y = (at.top + at.bottom) / 2;
      await log(`click ${times > 1 ? 'twice ' : ''}${after ? 'after' : 'before'} "${words}" @${Math.round(x)},${
        Math.round(y)}`);
      await me.clickAt(x, y, { times, mods });
      return true;
    },
    /** The middle and the edges of the block that holds these words, scrolled into view as a reader does. */
    async box(words, nth = 0) {
      if (!await evaluate(textAt(words, nth))) return null;
      for (let i = 0; i < 20; i++) {
        const at = await evaluate(textAt(words, nth));
        if (at.top > 90 && at.bottom < at.high - 380) break;
        const by = Math.max(-600, Math.min(600, Math.round(at.top - 300)));
        const from = await evaluate('scrollY');
        await me.wheel(by);
        if (await evaluate('scrollY') === from) break;
        work.scrolled += Math.abs(by);
      }
      const at = await evaluate(textAt(words, nth));
      return evaluate(`(() => { let el = document.elementFromPoint(${at.left + 2}, ${(at.top + at.bottom) / 2});
        el = el?.closest('[data-block-id]'); if (!el) return null; const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: (r.left + r.right) / 2,
          y: (r.top + r.bottom) / 2 }; })()`);
    },
    /** Where every block stands on the canvas, in the order of the page: what the author sees as the layout. */
    async layout(what) {
      await log(`LAYOUT ${what}: ${await evaluate(`[...document.querySelectorAll('[data-slot=agility-canvas] '
        + '[data-block-id]')].map((el) => { const r = el.getBoundingClientRect();
        return (el.getAttribute('aria-label') || '').slice(0, 26) + ' ' + [r.left, r.top + scrollY, r.width, r.height]
          .map(Math.round).join(','); }).join(' | ')`)}`);
    },
    /** What the editor says to the author right now, outside the page and the panel. */
    async notes(what) {
      await log(`NOTE ${what}: ${await evaluate(`[...document.querySelectorAll('[data-slot=agility-key-note],'
        + '#draft-error,[role=alert]')].map((el) => el.textContent.trim()).filter(Boolean).join(' // ')`) || '-'}`);
    },
    /** The clicks, keys and scrolling since last time. */
    async cost(what) {
      await log(`COST ${what}: ${work.clicks} clicks, ${work.keys} keys, ${work.scrolled} px of scrolling`);
      work.clicks = work.keys = work.scrolled = 0;
    },
    async drag([x1, y1], [x2, y2], { steps = 12, drop = true, held = '' } = {}) {
      work.clicks += 1;
      await log(`drag ${x1},${y1} -> ${x2},${y2}`);
      await me.mouse('mouseMoved', x1, y1);
      await me.mouse('mousePressed', x1, y1, { button: 'left', clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        await me.mouse('mouseMoved', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps, { button: 'left' });
        await pause(25);
      }
      if (held) await me.see(held);
      if (drop) { await me.mouse('mouseReleased', x2, y2, { button: 'left', clickCount: 1 }); await pause(400); }
    },
    /** Drags a file from a folder on the computer and lets go of it over the page. */
    async dropFile(path, x, y) {
      await log(`drop file at ${x},${y}`);
      const data = { items: [], files: [path], dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type, x, y, data });
      await pause(1500);
      await log(`the tab now shows ${(await evaluate('location.href')).replace(/^file:.*\//, 'file: ')}`);
    },
    /** The addresses of every open tab: a dropped file may open in a new one. */
    async tabs() {
      return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((t) => t.type === 'page')
        .map((t) => t.url.replace(/^file:.*\//, 'file: '));
    },
    async wheel(dy, x = width / 2, y = 450) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy });
      await pause(400);
    },
    /** One key or a chord: 'Enter', 'Control+z', 'Alt+ArrowRight'. */
    async key(chord, times = 1) {
      const parts = chord.split('+');
      const key = parts.pop();
      const modifiers = parts.reduce((sum, m) => sum + BITS[m], 0);
      const letter = key.length === 1;
      const base = { key: key === 'Space' ? ' ' : key, code: letter ? `Key${key.toUpperCase()}` : key, modifiers,
        windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0) };
      const text = key === 'Enter' ? '\r' : key === 'Space' ? ' ' : letter && !(modifiers & 7) ? key : undefined;
      for (let i = 0; i < times; i++) {
        await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, text });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
        await pause(60);
      }
      work.keys += times;
      await log(`key ${chord}${times > 1 ? ` x${times}` : ''}`);
      await pause(150);
    },
    async type(words, gap = 0) {
      work.keys += words.length;
      await log(`type "${words.slice(0, 70)}${words.length > 70 ? '...' : ''}"`);
      for (const char of words) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: char, text: char });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: char });
        if (gap) await pause(gap);
      }
      await pause(200);
    },
    /** Copies one of the sources in another tab, as that program would, and presses Ctrl+V here. */
    async paste(source) {
      const { html, text } = CLIPS[source];
      const other = await openTab(port, log);
      await other.send('Page.navigate', { url: new URL('/live', url).href });
      await pause(700);
      await other.send('Page.bringToFront');
      const done = await other.evaluate(`(() => { document.addEventListener('copy', (e) => { e.preventDefault();
        ${html ? `e.clipboardData.setData('text/html', ${JSON.stringify(html)});` : ''}
        e.clipboardData.setData('text/plain', ${JSON.stringify(text)}); }, { once: true });
        return document.execCommand('copy'); })()`);
      await other.close();
      await send('Page.bringToFront');
      await log(`copied from ${source}: ${done}`);
      await me.key('Control+v');
      await pause(500);
    },
    choose(...paths) { tab.state.files = paths; },
    close: () => tab.close(),
  };
  return me;
}
