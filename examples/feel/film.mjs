// Films the same five gestures in "now" and in "soft", with a pointer that is seen and moves as a hand does:
//   node examples/feel/film.mjs [--out feel-film] [--width 1440|390] [--way now|soft] [--repeat 3] [--no-video]
// It goes three times over the page, since each would spoil the other: once for the frame times, with nothing drawn or
// saved; once for the stills, where what moves is stopped at the same moment in both ways; and once for the film.
// Writes stills, one mp4 for each way and width (when ffmpeg is there), report.json, and index.html, where now and
// soft stand side by side. Ends with an error if a word of the page is lost.
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { freePort, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { article } from './article.mjs';
import { startFeelServer } from './serve.mjs';

const { values: args } = parseArgs({ options: { out: { type: 'string', default: 'feel-film' }, width: { type: 'string' },
  way: { type: 'string' }, repeat: { type: 'string', default: '3' }, 'no-video': { type: 'boolean', default: false } } });
const OUT = resolve(args.out), WAYS = args.way ? [args.way] : ['now', 'soft'];
const SIZES = [[1440, 900], [390, 844]].filter(([wide]) => !args.width || Number(args.width) === wide);
const WRITTEN = ' Nobody did the dishes until morning.';
const CANVAS = 'bp-agility [data-slot=agility-canvas]', UNDO = '.top ui-button[aria-label=Undo] [data-slot=button]';
const block = (/** @type {string} */ id) => `${CANVAS} [data-block-id=${id}]`;
const ORIGINAL = article();

/** In the page: the pointer, a clock for the frames, and a hold on all that moves on the canvas. */
const TOOLS = `(() => {
  if (window.feel) return;
  const feel = window.feel = {
    begin() {
      const times = feel.times = []; let last;
      const each = (now) => { if (feel.times !== times) return; if (last) times.push(now - last); last = now; requestAnimationFrame(each); };
      requestAnimationFrame(each);
    },
    end() { const { times } = feel; feel.times = null; return times; },
    hold(ms) {
      const moving = () => document.getAnimations().filter((a) => a.timeline === document.timeline
        && a.effect?.target?.closest?.('[data-slot=agility-canvas]') && a.playState !== 'finished');
      return new Promise((done) => {
        const until = performance.now() + 700;
        const look = () => {
          const all = feel.held ?? moving();
          if (!all.length) return performance.now() > until ? done(0) : requestAnimationFrame(look);
          feel.held = all;
          for (const a of all) { a.pause(); a.currentTime = ms; }
          requestAnimationFrame(() => requestAnimationFrame(() => done(all.length)));
        };
        look();
      });
    },
    go() {
      for (const a of feel.held ?? []) a.currentTime >= a.effect.getComputedTiming().endTime ? a.finish() : a.play();
      feel.held = null;
    },
    pointer() {
      const arrow = document.createElement('div');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.setAttribute('popover', 'manual');
      arrow.style.cssText = 'position:fixed;inset:0 auto auto 0;margin:0;padding:0;border:0;background:none;overflow:visible;'
        + 'pointer-events:none;width:0;height:0';
      arrow.innerHTML = '<svg width="24" height="28" viewBox="0 0 24 28" style="position:absolute;left:-3px;top:-2px;'
        + 'filter:drop-shadow(0 1px 2px #0006)"><path d="M3 2v19.5l5-4.6 3.3 7.6 3.6-1.6-3.3-7.4h6.9z" fill="#111" '
        + 'stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><i style="position:absolute;left:-15px;top:-15px;'
        + 'width:30px;height:30px;border-radius:50%;background:#1118;opacity:0;scale:.5;transition:opacity .12s,scale .12s"></i>';
      document.documentElement.append(arrow);
      const over = () => { try { arrow.hidePopover(); } catch {} arrow.showPopover(); };
      over();
      const ring = arrow.lastElementChild;
      addEventListener('pointermove', (e) => { arrow.style.translate = e.clientX + 'px ' + e.clientY + 'px'; }, true);
      addEventListener('pointerdown', () => { over(); ring.style.opacity = .3; ring.style.scale = 1; }, true);
      addEventListener('pointerup', () => { ring.style.opacity = 0; ring.style.scale = .5; }, true);
    },
  };
})()`;

/** Every frame Chrome draws, with its time, over a line of its own to the same tab. */
async function filmTab(port, name) {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = pages.find(({ type, url }) => type === 'page' && url.startsWith('http://127.0.0.1'));
  const line = new WebSocket(page.webSocketDebuggerUrl), dir = join(OUT, `frames-${name}`);
  await mkdir(dir, { recursive: true });
  await new Promise((done, fail) => { line.onopen = done; line.onerror = () => fail(new Error('no line to film over')); });
  let id = 0;
  const send = (method, params = {}) => line.send(JSON.stringify({ id: ++id, method, params }));
  const shots = [], writes = [];
  line.onmessage = ({ data }) => {
    const { method, params } = JSON.parse(String(data));
    if (method !== 'Page.screencastFrame') return;
    send('Page.screencastFrameAck', { sessionId: params.sessionId });
    const file = `${String(shots.length).padStart(5, '0')}.jpg`;
    shots.push({ file, at: params.metadata.timestamp });
    writes.push(writeFile(join(dir, file), Buffer.from(params.data, 'base64')));
  };
  send('Page.enable');
  send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
  return async () => {
    send('Page.stopScreencast');
    await pause(200);
    line.close();
    await Promise.all(writes);
    const list = shots.map(({ file, at }, i) => `file '${file}'\nduration ${((shots[i + 1]?.at ?? at + 0.8) - at).toFixed(4)}`);
    await writeFile(join(dir, 'list.txt'), `ffconcat version 1.0\n${list.join('\n')}\n`);
    const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'),
      '-vf', 'fps=60,pad=ceil(iw/2)*2:ceil(ih/2)*2', '-pix_fmt', 'yuv420p', '-crf', '18', join(OUT, `${name}.mp4`)]);
    return made.status === 0 ? `${name}.mp4` : null;
  };
}

/** @param {'times' | 'stills' | 'film'} pass */
async function run(port, way, [wide, high], pass) {
  const server = await startFeelServer(), tab = await openTab(port), { send, evaluate } = tab;
  const name = `${way}-${wide}`, stills = [], times = {};
  let hand = { x: wide * 0.62, y: high * 0.7 };
  const get = (/** @type {string} */ expression) => evaluate(expression);
  const until = async (/** @type {string} */ condition) => {
    for (const end = Date.now() + 15000; !(await get(condition).catch(() => false)); await pause(25)) {
      if (Date.now() > end) throw new Error(`${name}: waited too long for ${condition}`);
    }
  };
  const box = (/** @type {string} */ selector) => get(`(() => { const r = document.querySelector(${JSON.stringify(selector)})
    .getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2,
    y: r.top + r.height / 2 }; })()`);
  const still = async (/** @type {string} */ moment) => {
    if (pass !== 'stills') return;
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
    await writeFile(join(OUT, `${name}-${moment}.jpg`), Buffer.from(data, 'base64'));
    stills.push(moment);
  };
  /** What moves is stopped `ms` in, the same in both ways. Where nothing moves, the page is as it is. */
  const stopped = async (/** @type {[string, number][]} */ ...moments) => {
    if (pass !== 'stills') return;
    for (const [moment, ms] of moments) { await get(`feel.hold(${ms})`); await still(moment); }
    await get('feel.go()');
  };
  const mouse = (/** @type {string} */ type, held = false) => send('Input.dispatchMouseEvent', { type, ...hand,
    button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  /** A hand's way: slow, fast, slow, and a little bent. */
  const go = async (/** @type {{ x: number, y: number }} */ to, held = false) => {
    const from = hand, far = Math.hypot(to.x - from.x, to.y - from.y), begun = performance.now();
    const ms = Math.min(1150, 320 + far * 1.5);
    for (let t = 0; t < 1;) {
      t = Math.min(1, (performance.now() - begun) / ms);
      const way = t * t * t * (10 - 15 * t + 6 * t * t);
      hand = { x: from.x + (to.x - from.x) * way + Math.sin(Math.PI * way) * Math.min(7, far * 0.03), y: from.y + (to.y - from.y) * way };
      await mouse('mouseMoved', held);
      await pause(6);
    }
  };
  const press = async () => { await mouse('mousePressed', true); await pause(90); };
  const letGo = () => mouse('mouseReleased');
  const click = async (/** @type {string} */ selector) => { await go(await box(selector)); await pause(120); await press(); await letGo(); };
  const rested = async () => { await pause(500); await until(`document.querySelector('bp-agility').readOnly === false`); await pause(250); };
  const timed = async (/** @type {string} */ gesture, /** @type {() => Promise<void>} */ make) => {
    await get('feel.begin()');
    await make();
    const took = await get('feel.end()');
    if (pass === 'times') times[gesture] = took;
  };
  /** Over the block, to its six dots, and takes it. */
  const take = async (/** @type {string} */ id) => {
    const at = await box(`${block(id)} > :first-child`);
    await go({ x: Math.min(at.left + 130, at.x), y: Math.min(at.top + 22, at.y) });
    await until(`!!document.querySelector('${block(id)} [data-grip]')`);
    const grip = await box(`${block(id)} [data-grip]`);
    await go({ x: Math.max(5, grip.x), y: grip.y });
    await pause(140);
    await press();
  };
  const carry = async (/** @type {string} */ id, /** @type {number} */ dy) => {
    const from = hand;
    await go({ x: from.x + 3, y: from.y + Math.sign(dy) * 16 }, true);
    await pause(170);
    await still(`${id}-lifted`);
    await go({ x: from.x + 14, y: from.y + dy }, true);
    await pause(320);
    await still(`${id}-on-the-way`);
  };
  const page = () => get(`document.querySelector('bp-agility').section`);
  const byId = (/** @type {any} */ section) => JSON.stringify([...section.blocks].sort((a, b) => a.id < b.id ? -1 : 1));
  /** The page as the editor opened it. @type {any} */ let first;
  const kept = async (/** @type {string} */ when, same = false, expected = first) => {
    const now = await page(), whole = (/** @type {any} */ s) => same ? s.blocks.map(({ id }) => id).join() + byId(s) : byId(s);
    if (whole(now) !== whole(expected)) throw new Error(`${name}: the page is not what it should be ${when}`);
  };
  const open = async (/** @type {string} */ top, room = 96) => {
    const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ section: ORIGINAL, fields: [] }) });
    if (!put.ok) throw new Error(`the article wasn't taken: ${await put.text()}`);
    await send('Page.navigate', { url: `${server.url}?feel=${way}` });
    await until(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
      && [...document.querySelectorAll('${CANVAS} img')].every((i) => i.complete && i.naturalWidth)
      && document.documentElement.dataset.feel === '${way}'`);
    await get('document.fonts.ready.then(() => true)');
    await get(TOOLS);
    if (pass !== 'times') await get('feel.pointer()');
    if (top) await get(`(scrollTo({ top: scrollY + document.querySelector('${block(top)}').getBoundingClientRect().top - ${room},
      behavior: 'instant' }), true)`);
    await mouse('mouseMoved');
    await pause(500);
    first = await page();
    const words = (/** @type {any} */ s) => s.blocks.map((b) => b.heading ?? b.text ?? b.caption ?? b.items.join()).join();
    if (words(first) !== words(ORIGINAL)) throw new Error(`${name}: the article is not all there`);
  };

  try {
    await send('Emulation.setDeviceMetricsOverride', { width: wide, height: high, deviceScaleFactor: pass === 'stills' ? 2 : 1,
      mobile: false });
    await open('');
    await still('page');
    const stop = pass === 'film' ? await filmTab(port, name) : null;

    // 1. A paragraph goes down past the quote. 2. And back, by the button in the row.
    await open('light');
    await take('morning');
    await still('morning-resting');
    const [own, quote] = [await box(block('morning')), await box(block('quote'))];
    await timed('move text', async () => {
      await carry('morning', quote.y - own.bottom + 34);
      await letGo();
      await stopped(['morning-landing', 70]);
      await rested();
    });
    await still('morning-settled');
    await kept('after the move');
    if ((await page()).blocks[4].id !== 'quote') throw new Error(`${name}: the paragraph did not go past the quote`);
    await go(await box(UNDO));
    await pause(200);
    await timed('undo', async () => {
      await press();
      await letGo();
      await stopped(['undo-way', 110], ['undo-shown', 400]);
      await rested();
    });
    await still('undo-done');
    await kept('after Undo', true);

    // 3. The picture goes up past the first paragraph.
    await open('');
    await take('lake');
    const [lake, lead] = [await box(block('lake')), await box(block('lead'))];
    await timed('move picture', async () => {
      await carry('lake', lead.y - lake.top - 26);
      await letGo();
      await stopped(['lake-landing', 70]);
      await rested();
    });
    await still('lake-settled');
    await kept('after the picture');
    if ((await page()).blocks[1].id !== 'lake') throw new Error(`${name}: the picture did not go past the paragraph`);

    // 4. The list is on its way, and the author thinks better of it.
    await open('quote');
    await take('list');
    const [list, days] = [await box(block('list')), await box(block('days'))];
    await timed('change your mind', async () => {
      await carry('list', days.y - list.top - 24);
      await tab.key('Escape');
      await stopped(['list-going-home', 70]);
      await letGo();
      await rested();
    });
    await still('list-home');
    await kept('after Escape', true);

    // 5. A line is written, and taken back.
    await open('quote');
    const end = await get(`(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector(
      '${block('days')} > :first-child')); const all = range.getClientRects(), r = all[all.length - 1];
      return { x: r.right - 1, y: r.top + r.height / 2 }; })()`);
    await go(end);
    await pause(120);
    await press();
    await letGo();
    await until(`!!document.querySelector('${CANVAS} [data-slot=agility-text]')`);
    await tab.key('End');
    await pause(400);
    await still('write-open');
    await timed('write', async () => {
      for (const letter of WRITTEN) {
        await send('Input.insertText', { text: letter });
        await pause(letter === ' ' ? 95 : 42);
      }
      await pause(400);
    });
    await still('write-written');
    await tab.key('Escape');
    await rested();
    const wrote = structuredClone(first), line = wrote.blocks.find(({ id }) => id === 'days');
    line.text += WRITTEN;
    await kept('after writing', true, wrote);
    await click(UNDO);
    await rested();
    await still('write-undone');
    await kept('after the words were taken back', true);

    // Not a gesture, but where the row was slow before: the page scrolled to its end and back.
    if (pass === 'times') {
      await open('');
      await timed('scroll', async () => {
        for (const down of [1, -1]) for (let i = 0; i < 45; i++) {
          await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...hand, deltaX: 0, deltaY: down * 40 });
          await pause(10);
        }
        await pause(300);
      });
    }
    return { stills, times, film: stop ? await stop() : null };
  } finally {
    await tab.close();
    await server.close();
  }
}

const sum = (/** @type {number[]} */ all) => {
  const sorted = [...all].sort((a, b) => a - b);
  return { frames: all.length, median: +(sorted[sorted.length >> 1] ?? 0).toFixed(1), slowest: +(sorted.at(-1) ?? 0).toFixed(1),
    over50: all.filter((ms) => ms > 50).length };
};

const WORDS = { page: 'The page', 'morning-resting': 'Taken, not yet moved', 'morning-lifted': 'Lifted', 'morning-on-the-way': 'On the way',
  'morning-landing': 'Let go, 70 ms in', 'morning-settled': 'Settled', 'undo-way': 'Undo, 110 ms in', 'undo-shown': 'Undo, 400 ms in',
  'undo-done': 'After Undo', 'lake-lifted': 'The picture, lifted', 'lake-on-the-way': 'The picture, on the way',
  'lake-landing': 'The picture let go, 70 ms in', 'lake-settled': 'The picture, settled', 'list-lifted': 'The list, lifted',
  'list-on-the-way': 'The list, on the way', 'list-going-home': 'Escape, 70 ms in', 'list-home': 'Home again',
  'write-open': 'A text is open', 'write-written': 'Written', 'write-undone': 'The words taken back' };

function sheet(/** @type {any[]} */ all) {
  const parts = SIZES.map(([wide]) => {
    const by = Object.fromEntries(all.filter((each) => each.wide === wide).map((each) => [each.way, each]));
    const first = by[WAYS[0]], cell = (/** @type {any} */ t) => t ? `<td>${t.median}</td><td>${t.slowest}</td><td>${t.over50}</td>` : '';
    const table = `<table><tr><th></th>${WAYS.map((way) => `<th colspan="3">${way}</th>`).join('')}</tr><tr><th>ms a frame</th>${
      WAYS.map(() => '<th>median</th><th>slowest</th><th>over 50</th>').join('')}</tr>${Object.keys(first.times).map((gesture) =>
      `<tr><th>${gesture}</th>${WAYS.map((way) => cell(by[way].times[gesture])).join('')}</tr>`).join('')}</table>`;
    const films = WAYS.map((way) => by[way].film ? `<figure><video src="${by[way].film}" controls loop muted></video><figcaption>${way}</figcaption></figure>` : '').join('');
    return `<h1>${wide} px</h1>${table}<div class="pair">${films}</div>${first.stills.map((moment) => `<h2>${WORDS[moment] ?? moment}</h2>
      <div class="pair">${WAYS.map((way) => `<figure><img loading="lazy" src="${way}-${wide}-${moment}.jpg" alt=""><figcaption>${way}</figcaption></figure>`).join('')}</div>`).join('')}`;
  });
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Now and soft</title><style>
    body{font:15px/1.5 system-ui,sans-serif;margin:32px auto;max-width:1800px;padding:0 24px;background:#efeae0;color:#1d1b18}
    h1{margin:64px 0 16px}h2{font-size:16px;margin:40px 0 8px}.pair{display:flex;gap:16px;align-items:flex-start}
    figure{margin:0;flex:1 1 0;min-width:0;max-width:900px}img,video{display:block;width:100%;border-radius:6px;box-shadow:0 1px 3px #0003}
    figcaption{color:#6a655d;padding-top:4px}table{border-collapse:collapse;margin:16px 0;font-variant-numeric:tabular-nums}
    th,td{padding:4px 14px 4px 0;text-align:right;font-weight:400}th:first-child{text-align:left}tr:first-child th{font-weight:600}
    </style>${parts.join('')}`;
}

await mkdir(OUT, { recursive: true });
const port = await freePort();
let pid;
try {
  pid = await startChrome(port, { mouse: true });
  const all = [];
  for (const size of SIZES) for (const way of WAYS) {
    /** @type {Record<string, number[]>} */ const pooled = {};
    for (let i = 0; i < Number(args.repeat); i++) {
      const { times } = await run(port, way, size, 'times');
      for (const [gesture, took] of Object.entries(times)) (pooled[gesture] ??= []).push(...took);
    }
    const { stills } = await run(port, way, size, 'stills');
    const film = args['no-video'] ? null : (await run(port, way, size, 'film')).film;
    const times = Object.fromEntries(Object.entries(pooled).map(([gesture, took]) => [gesture, sum(took)]));
    all.push({ way, wide: size[0], stills, film, times });
    console.log(`${way} at ${size[0]} px: ${stills.length} stills${film ? ', a film' : ''}, no word lost`);
    console.table(times);
  }
  await writeFile(join(OUT, 'report.json'), JSON.stringify(all, null, 2));
  await writeFile(join(OUT, 'index.html'), sheet(all));
  console.log(`See ${join(OUT, 'index.html')}`);
} finally {
  await stopOwnedChrome(port, pid);
}
