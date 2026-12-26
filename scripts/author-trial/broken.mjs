// A picture that can't be loaded, beside others on the page of dev-image-parity: how often the canvas is drawn as the page
// opens, and what shape the broken picture has, frame by frame.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const { lookTab } = await at('test-support/look-tab.mjs');
const BLOCKS = [['h', { type: 'heading', level: 1, heading: 'Pictures' }, [1, 5, 2, 21], [1, 1, 2, 9]],
  ['rel', { src: '/favicon.svg', alt: 'Icon', caption: 'Root path' }, [2, 2, 6, 8], [2, 1, 6, 5]],
  ['missing', { src: '/missing.png', alt: 'Missing picture', caption: 'Missing' }, [2, 9, 6, 15], [2, 5, 6, 9]],
  ['wide', { src: '/media/start-shape.png', alt: 'Shape', caption: 'Wide' }, [2, 16, 5, 24], [6, 1, 9, 9]]]
  .map(([id, more, wide, compact]) => ({ id, type: 'figure', ...more, wide, compact }));
const WATCH = `(() => { window.told = []; const tell = (w) => told.length < 60 && told.push(Math.round(performance.now()) + ' ' + w); let last = '';
  const start = () => { const canvas = document.querySelector('[data-slot=agility-canvas]'); if (!canvas) return requestAnimationFrame(start);
    new MutationObserver((all) => { const n = all.filter((m) => [...m.addedNodes].some((x) => x.dataset?.blockId === 'missing')).length; if (n) tell('DRAWN ' + n + ' frame ' + canvas.dataset.frame + ' width ' + canvas.dataset.viewport + ' limit ' + canvas.dataset.columnLimit); }).observe(canvas, { childList: true });
    canvas.addEventListener('error', (e) => tell('error on ' + e.target.closest('[data-block-id]')?.dataset.blockId), true);
    const look = () => { const img = canvas.querySelector('[data-block-id=missing] img'); const now = img ? getComputedStyle(img).aspectRatio + ' complete ' + img.complete : '-';
      if (now !== last) tell('shape ' + (last = now)); if (performance.now() < 6000) requestAnimationFrame(look); }; look(); }; start(); })()`;
test('a broken picture', { concurrency: 2 }, async (t) => {
  await Promise.all(Array.from({ length: 6 }, (_, i) => t.test(`${i}`, { timeout: 60000 }, async (s) => {
    const { view, open, evaluate, send } = await lookTab(s, BLOCKS);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
    await view(1280, 'light', 1400);
    await open('/', `!!document.querySelector('bp-agility [data-block-id=wide]')`, 'light');
    const now = await evaluate(`(async () => { const el = document.querySelector('bp-agility'); el.frame = 'wide';
      await Promise.all([...el.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
      return getComputedStyle(el.querySelector('[data-block-id=missing] img')).aspectRatio; })()`);
    await pause(2000);
    const later = await evaluate(`getComputedStyle(document.querySelector('[data-block-id=missing] img')).aspectRatio`);
    s.diagnostic(`SHAPE at once ${now} | 2 s later ${later} | drawn ${await evaluate("told.filter((w) => w.includes('DRAWN')).length")} times`);
    if (i < 2) for (const line of await evaluate('told')) s.diagnostic(`LOG ${line}`);
  })));
});
