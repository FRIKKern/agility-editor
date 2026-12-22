import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { freePort } from './chrome-env.mjs';
import { author, blocks } from './text-owner-author.mjs';
import { startTestChrome } from '../scripts/lib/chrome.mjs';
const DIMS = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800"/></svg>';
const BARE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32"/></svg>';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const [h1, p1, p2] = blocks();
const q = (l) => `document.querySelector('ui-button[aria-label="${l}"] [data-slot=button]')`;
test('diag', async (t) => {
  const port = await freePort(); await startTestChrome(t, port);
  let asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    const [type, body] = req.url.includes('png') ? ['image/png', PNG] : ['image/svg+xml', req.url.includes('bare') ? BARE : DIMS];
    const cc = req.url.includes('keep') ? 'max-age=600' : 'no-store';
    setTimeout(() => { res.writeHead(200, { 'content-type': type, 'cache-control': cc }); res.end(body); }, 100);
  });
  await new Promise((d) => server.listen(0, '127.0.0.1', d));
  const own = `http://127.0.0.1:${server.address().port}/`;
  for (const at of ['page', 'app']) for (const src of [...at === 'page' ? ['/favicon.svg', '/media/start-shape.png'] : [], own + 'dims', own + 'bare', own + 'png', own + 'keep-bare']) {
    const a = await author(port, at, { blocks: [h1, p1, { id: 'photo', type: 'figure', alt: 'x' }, p2] });
    try {
      await a.server.elsewhere((s) => { s.blocks.find((b) => b.id === 'photo').src = src; });
      await a.reload(); await sleep(400); await a.pressOn(a.block('p1')); await sleep(200);
      await a.evaluate(`(() => { window.seen = []; const c = document.querySelector('[data-slot=agility-canvas]');
        const sync = () => { for (const i of c.querySelectorAll('img')) if (!i.known) { i.known = 1;
          const row = { complete: i.complete, w: i.naturalWidth, h: Math.round(i.getBoundingClientRect().height), y: Math.round(scrollY) };
          seen.push(row); const t0 = performance.now();
          i.addEventListener('load', () => { row.loadMs = Math.round(performance.now() - t0); row.h2 = Math.round(i.getBoundingClientRect().height); row.y2 = Math.round(scrollY); });
          requestAnimationFrame(() => { row.hFrame = Math.round(i.getBoundingClientRect().height); row.live = i.isConnected; }); } };
        new MutationObserver(sync).observe(c, { childList: true }); })()`);
      const take = async (name, step) => { asked = []; await a.evaluate('seen.length = 0'); await step(); await sleep(700);
        console.log('DIAG', JSON.stringify({ at, src: src.replace(own, 'own/'), name, asked: asked.length, seen: await a.evaluate('seen') })); };
      await a.evaluate(`${q('Lead paragraph')}.scrollIntoView({ block: 'center' })`);
      await take('lead', () => a.evaluate(`${q('Lead paragraph')}.click()`));
      await take('undo', () => a.evaluate(`${a.button('Undo')}.click()`));
      for (let i = 0; i < 3; i++) {
        for (const [l, text] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
          await a.evaluate(`document.querySelector('input[aria-label="${l}"]').focus()`); await a.send('Input.insertText', { text }); }
        await take('add', () => a.evaluate(`${q('Add field and fill this block')}.click()`));
        await take('stop', () => a.evaluate(`${q('Stop filling this block')}.click()`));
        await take('undo stop', () => a.evaluate(`${a.button('Undo')}.click()`));
        await take('undo add', () => a.evaluate(`${a.button('Undo')}.click()`));
      }
    } catch (e) { console.log('DIAG', at, src, String(e).slice(0, 300)); } finally { await a.close(); }
  }
  server.close();
});
