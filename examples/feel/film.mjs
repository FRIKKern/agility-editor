// Films the same five gestures in "now" and in "soft", with a pointer that is seen and moves as a hand does:
//   node examples/feel/film.mjs [--out feel-film] [--width 1440|390] [--way now|soft] [--pass times,stills,film]
//     [--gesture text,undo,picture,mind,write] [--repeat 3] [--limit 150]
// It goes over the page in rounds, since each would spoil the other: some for the frame times, with nothing drawn or
// saved; one for the stills, where what moves is stopped at the same moment in both ways; and one for the clips, one
// for each gesture. A round that isn't over in `--limit` seconds, or fails, says so and where it was. The next one gets
// a fresh Chrome, and the script ends with an error. Also when a word of the page is lost.
// What was filmed before in the same folder is kept, so that a run can make only what is missing. Without ffmpeg the
// frames are saved, and clip.mjs makes the clips afterwards.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { freePort, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { article } from './article.mjs';
import { frameList, GESTURES, makeClip, note, WAYS, writeSheet } from './clip.mjs';
import { startFeelServer } from './serve.mjs';

const { values: args } = parseArgs({ options: { out: { type: 'string', default: 'feel-film' }, width: { type: 'string' },
  way: { type: 'string' }, pass: { type: 'string', default: 'times,stills,film' },
  gesture: { type: 'string', default: Object.keys(GESTURES).join() }, repeat: { type: 'string', default: '3' },
  limit: { type: 'string', default: '150' } } });
/** @param {string} what @param {string | undefined} asked @param {string[]} all */
const chosen = (what, asked, all) => {
  const some = asked?.split(',') ?? all, wrong = some.find((one) => !all.includes(one));
  if (wrong !== undefined) throw new Error(`--${what} is ${all.join(', ')}, not "${wrong}"`);
  return some;
};
const OUT = resolve(args.out), LIMIT = Number(args.limit), PASSES = chosen('pass', args.pass, ['times', 'stills', 'film']);
const ways = chosen('way', args.way, WAYS), gestures = chosen('gesture', args.gesture, Object.keys(GESTURES));
const sizes = chosen('width', args.width, ['1440', '390']).map((wide) => wide === '390' ? [390, 844] : [1440, 900]);
if (!(LIMIT > 0)) throw new Error('--limit is a number of seconds');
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

/** Every frame Chrome draws, with its time, over a line of its own to the same tab. @param {number} port
 * @param {string} at the page's address: another tab can still be there */
async function openLine(port, at) {
  const list = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(10_000) });
  const page = (await list.json()).find(({ type, url }) => type === 'page' && url.startsWith(at));
  if (!page) throw new Error('no tab to film');
  const line = new WebSocket(page.webSocketDebuggerUrl);
  // Listened to at once. A folder was made first, and when the line had opened by then nobody was told: that is how the
  // round at 390 px stood still for 16 minutes.
  await new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error('the line to film over did not open in 10 s')), 10_000);
    line.onopen = () => { clearTimeout(late); done(undefined); };
    line.onerror = () => { clearTimeout(late); fail(new Error('no line to film over')); };
  });
  let id = 0;
  /** @type {{ dir: string, shots: { file: string, at: number }[], writes: Promise<void>[] } | null} */ let roll = null;
  const send = (/** @type {string} */ method, params = {}) => line.send(JSON.stringify({ id: ++id, method, params }));
  line.onmessage = ({ data }) => {
    const { method, params } = JSON.parse(String(data));
    if (method !== 'Page.screencastFrame') return;
    send('Page.screencastFrameAck', { sessionId: params.sessionId });
    if (!roll) return;
    const file = `${String(roll.shots.length).padStart(5, '0')}.jpg`, now = Date.now() / 1000, drawn = params.metadata.timestamp;
    roll.shots.push({ file, at: Math.abs(drawn - now) < 5 ? drawn : now });
    roll.writes.push(writeFile(join(roll.dir, file), Buffer.from(params.data, 'base64')));
  };
  send('Page.enable');
  return {
    /** Only the frames from here on are kept, and the page stands still in the first. @param {string} name */
    async roll(name) {
      const dir = join(OUT, `frames-${name}`);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      const mine = roll = { dir, shots: [], writes: [] };
      send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
      for (const end = Date.now() + 5000; !mine.shots.length; await pause(10)) {
        if (Date.now() > end) throw new Error(`Chrome drew no frame of ${name} in 5 s`);
      }
      return async (/** @type {number} */ start, /** @type {number} */ seconds) => {
        await pause(150);
        send('Page.stopScreencast');
        roll = null;
        await Promise.all(mine.writes);
        await writeFile(join(dir, 'list.txt'), frameList(mine.shots, start, seconds));
      };
    },
    close() { line.close(); },
  };
}

/** One round. @param {number} port @param {string} way @param {number[]} size @param {string} pass
 * @param {{ now: string }} doing what it is at, for the message when its time is up */
async function run(port, way, [wide, high], pass, doing) {
  doing.now = 'it opened a tab';
  const server = await startFeelServer(), tab = await openTab(port), { send, evaluate } = tab;
  const name = `${way}-${wide}`, times = {}, clips = {};
  let stills = 0;
  /** @type {Awaited<ReturnType<typeof openLine>> | null} */ let line = null;
  let hand = { x: wide * 0.62, y: high * 0.7 };
  const wants = (/** @type {string[]} */ ...some) => some.some((gesture) => gestures.includes(gesture));
  const get = (/** @type {string} */ expression) => evaluate(expression);
  const until = async (/** @type {string} */ condition) => {
    for (const end = Date.now() + 15000; !(await get(condition).catch(() => false)); await pause(25)) {
      if (Date.now() > end) throw new Error(`waited too long for ${condition}`);
    }
  };
  const box = (/** @type {string} */ selector) => get(`(() => { const r = document.querySelector(${JSON.stringify(selector)})
    .getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2,
    y: r.top + r.height / 2 }; })()`);
  const still = async (/** @type {string} */ moment) => {
    if (pass !== 'stills') return;
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
    await writeFile(join(OUT, `${name}-${moment}.jpg`), Buffer.from(data, 'base64'));
    stills++;
  };
  /** What moves is stopped `ms` in, the same in both ways. Where nothing moves, the page is as it is. */
  const stopped = async (/** @type {[string, number][]} */ ...moments) => {
    if (pass !== 'stills') return;
    for (const [moment, ms] of moments) { await get(`feel.hold(${ms})`); await still(moment); }
    await get('feel.go()');
  };

  // The hand keeps time. In a clip each part of a gesture has its place on one clock from the first frame, so what one
  // part is late with isn't handed on, and "now" and "soft" stay in step to the end.
  let filming = false, due = 0, planned = 0, late = 0;
  /** @param {number} ms how long the next part takes @returns {number} when it began */
  const part = (ms) => {
    const now = performance.now(), behind = now - due;
    if (filming) late = Math.max(late, behind);
    // Too far behind the hand would jump: then it goes on from here, and the clip's `late` tells.
    if (!filming || behind > 200) due = now;
    const from = due;
    due += ms;
    planned += ms;
    return from;
  };
  const rest = async (/** @type {number} */ ms) => { part(ms); await pause(Math.max(0, due - performance.now())); };
  const clip = async (/** @type {string} */ gesture, /** @type {() => Promise<void>} */ make) => {
    doing.now = `"${GESTURES[gesture]}"`;
    if (pass !== 'film' || !wants(gesture)) { await make(); return; }
    const cut = await /** @type {NonNullable<typeof line>} */ (line).roll(`${name}-${gesture}`);
    await pause(250);
    const start = Date.now() / 1000;
    [filming, due, planned, late] = [true, performance.now(), 0, 0];
    await rest(300);
    await make();
    filming = false;
    await cut(start, planned / 1000);
    clips[gesture] = { seconds: planned / 1000, late: Math.round(late) };
  };

  const mouse = (/** @type {string} */ type, held = false) => send('Input.dispatchMouseEvent', { type, ...hand,
    button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  /** A hand's way: slow, fast, slow, and a little bent. */
  const go = async (/** @type {{ x: number, y: number }} */ to, /** @type {number} */ ms, held = false) => {
    const from = hand, far = Math.hypot(to.x - from.x, to.y - from.y), begun = part(ms);
    for (let t = 0; t < 1;) {
      t = Math.min(1, Math.max(0, performance.now() - begun) / ms);
      const way = t * t * t * (10 - 15 * t + 6 * t * t);
      hand = { x: from.x + (to.x - from.x) * way + Math.sin(Math.PI * way) * Math.min(7, far * 0.03), y: from.y + (to.y - from.y) * way };
      await mouse('mouseMoved', held);
      await pause(6);
    }
  };
  const press = async () => { await mouse('mousePressed', true); await rest(90); };
  const letGo = () => mouse('mouseReleased');
  const saved = () => until(`document.querySelector('bp-agility').readOnly === false`);
  const timed = async (/** @type {string} */ gesture, /** @type {() => Promise<void>} */ make) => {
    if (pass !== 'times') { await make(); return; }
    await get('feel.begin()');
    await make();
    times[gesture] = await get('feel.end()');
  };
  /** Over the block, to its six dots, and takes it. */
  const take = async (/** @type {string} */ id) => {
    const at = await box(`${block(id)} > :first-child`);
    await go({ x: Math.min(at.left + 130, at.x), y: Math.min(at.top + 22, at.y) }, 800);
    await until(`!!document.querySelector('${block(id)} [data-grip]')`);
    const grip = await box(`${block(id)} [data-grip]`);
    await go({ x: Math.max(5, grip.x), y: grip.y }, 420);
    await rest(160);
    await press();
  };
  const carry = async (/** @type {string} */ id, /** @type {number} */ dy) => {
    const from = hand;
    await go({ x: from.x + 3, y: from.y + Math.sign(dy) * 16 }, 340, true);
    await rest(170);
    await still(`${id}-lifted`);
    await go({ x: from.x + 14, y: from.y + dy }, 1000, true);
    await rest(330);
    await still(`${id}-on-the-way`);
  };
  const page = () => get(`document.querySelector('bp-agility').section`);
  const byId = (/** @type {any} */ section) => JSON.stringify([...section.blocks].sort((a, b) => a.id < b.id ? -1 : 1));
  /** The page as the editor opened it. @type {any} */ let first;
  const kept = async (/** @type {string} */ when, same = false, expected = first) => {
    const now = await page(), whole = (/** @type {any} */ s) => same ? s.blocks.map(({ id }) => id).join() + byId(s) : byId(s);
    if (whole(now) !== whole(expected)) throw new Error(`the page is not what it should be ${when}`);
  };
  /** Never filmed: a page that loads is empty for a moment. */
  const open = async (/** @type {string} */ top, room = 96) => {
    doing.now = 'it opened the page';
    const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ section: ORIGINAL, fields: [] }), signal: AbortSignal.timeout(10_000) });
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
    // From the same place each time.
    hand = { x: wide * 0.62, y: high * 0.7 };
    await mouse('mouseMoved');
    await pause(500);
    first = await page();
    const words = (/** @type {any} */ s) => s.blocks.map((b) => b.heading ?? b.text ?? b.caption ?? b.items.join()).join();
    if (words(first) !== words(ORIGINAL)) throw new Error('the article is not all there');
  };

  try {
    await send('Emulation.setDeviceMetricsOverride', { width: wide, height: high, deviceScaleFactor: pass === 'stills' ? 2 : 1,
      mobile: false });
    if (pass !== 'times') await open('');
    await still('page');
    doing.now = 'it opened the line to film over';
    if (pass === 'film') line = await openLine(port, server.url);

    // 1. A paragraph goes down past the quote. 2. And back, by the button in the row.
    if (wants('text', 'undo')) {
      await open('light');
      const [own, quote] = [await box(block('morning')), await box(block('quote'))];
      await clip('text', async () => {
        await take('morning');
        await still('morning-resting');
        await timed('move text', async () => {
          await carry('morning', quote.y - own.bottom + 34);
          await letGo();
          await stopped(['morning-landing', 70]);
          await rest(1100);
        });
      });
      await saved();
      await still('morning-settled');
      await kept('after the move');
      if ((await page()).blocks[4].id !== 'quote') throw new Error('the paragraph did not go past the quote');
    }
    if (wants('undo')) {
      // The button isn't in the same place in both ways, so the hand is there before the clip begins.
      await go(await box(UNDO), 900);
      await pause(300);
      await clip('undo', () => timed('undo', async () => {
        await press();
        await letGo();
        await stopped(['undo-way', 110], ['undo-shown', 400]);
        await rest(1500);
      }));
      await saved();
      await still('undo-done');
      await kept('after Undo', true);
    }

    // 3. The picture goes up past the first paragraph.
    if (wants('picture')) {
      await open('');
      const [lake, lead] = [await box(block('lake')), await box(block('lead'))];
      await clip('picture', async () => {
        await take('lake');
        await timed('move picture', async () => {
          await carry('lake', lead.y - lake.top - 26);
          await letGo();
          await stopped(['lake-landing', 70]);
          await rest(1100);
        });
      });
      await saved();
      await still('lake-settled');
      await kept('after the picture');
      if ((await page()).blocks[1].id !== 'lake') throw new Error('the picture did not go past the paragraph');
    }

    // 4. The list is on its way, and the author thinks better of it.
    if (wants('mind')) {
      await open('quote');
      const [list, days] = [await box(block('list')), await box(block('days'))];
      await clip('mind', async () => {
        await take('list');
        await timed('change your mind', async () => {
          await carry('list', days.y - list.top - 24);
          await tab.key('Escape');
          await stopped(['list-going-home', 70], ['list-landed', 210]);
          await rest(140);
          await letGo();
          await rest(1100);
        });
      });
      await saved();
      await still('list-home');
      await kept('after Escape', true);
    }

    // 5. A line is written, and taken back.
    if (wants('write')) {
      await open('quote');
      const end = await get(`(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector(
        '${block('days')} > :first-child')); const all = range.getClientRects(), r = all[all.length - 1];
        return { x: r.right - 1, y: r.top + r.height / 2 }; })()`);
      const undo = await box(UNDO), wrote = structuredClone(first);
      wrote.blocks.find(({ id }) => id === 'days').text += WRITTEN;
      await clip('write', async () => {
        await go(end, 800);
        await rest(120);
        await press();
        await letGo();
        await until(`!!document.querySelector('${CANVAS} [data-slot=agility-text]')`);
        await tab.key('End');
        await rest(500);
        await still('write-open');
        await timed('write', async () => {
          for (const letter of WRITTEN) {
            await send('Input.insertText', { text: letter });
            await rest(letter === ' ' ? 95 : 46);
          }
          await rest(400);
        });
        await still('write-written');
        await tab.key('Escape');
        await saved();
        await rest(800);
        await kept('after writing', true, wrote);
        await go(undo, 900);
        await rest(150);
        await press();
        await letGo();
        await rest(1300);
      });
      await saved();
      await still('write-undone');
      await kept('after the words were taken back', true);
    }

    // Not a gesture, but where the row was slow before: the page scrolled to its end and back.
    if (pass === 'times' && gestures.length === Object.keys(GESTURES).length) {
      await open('');
      await timed('scroll', async () => {
        for (const down of [1, -1]) for (let i = 0; i < 45; i++) {
          await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...hand, deltaX: 0, deltaY: down * 40 });
          await pause(10);
        }
        await pause(300);
      });
    }
    return { stills, times, clips };
  } finally {
    line?.close();
    await tab.close();
    await server.close().catch(() => {});
  }
}

const sum = (/** @type {number[]} */ all) => {
  const sorted = [...all].sort((a, b) => a - b);
  return { frames: all.length, median: +(sorted[sorted.length >> 1] ?? 0).toFixed(1), slowest: +(sorted.at(-1) ?? 0).toFixed(1),
    over50: all.filter((ms) => ms > 50).length };
};

await mkdir(OUT, { recursive: true });
/** @type {{ port: number, pid: number | null } | null} */ let chrome = null;
const fresh = async () => {
  if (chrome) await stopOwnedChrome(chrome.port, chrome.pid);
  chrome = null;
  const port = await freePort();
  return chrome = { port, pid: await startChrome(port, { mouse: true }) };
};
/** @type {string[]} */ const failed = [];
/** One round and no longer than `LIMIT`. One that fails leaves nothing behind for the next: its Chrome is stopped, and
 * with that all it still waits for. @param {string} way @param {number[]} size @param {string} pass */
async function round(way, size, pass) {
  const doing = { now: 'Chrome started' }, over = new AbortController(), name = `${way} at ${size[0]} px, ${pass}`;
  try {
    const { port } = chrome ?? await fresh(), work = run(port, way, size, pass, doing);
    work.catch(() => {});
    return await Promise.race([work, pause(LIMIT * 1000, undefined, { signal: over.signal }).then(() => {
      throw new Error(`not over in ${LIMIT} s, so it was stopped`);
    })]);
  } catch (error) {
    failed.push(name);
    console.error(`FAILED ${name}: ${error.message} (while ${doing.now}). The next round goes on.`);
    if (chrome) await stopOwnedChrome(chrome.port, chrome.pid).catch((/** @type {Error} */ e) => console.error(e.message));
    chrome = null;
    return null;
  } finally {
    over.abort();
  }
}

try {
  for (const size of sizes) for (const way of ways) {
    const name = `${way}-${size[0]}`, said = `${way} at ${size[0]} px`;
    if (PASSES.includes('times')) {
      /** @type {Record<string, number[]>} */ const pooled = {};
      for (let i = 0; i < Number(args.repeat); i++) {
        const made = await round(way, size, 'times');
        for (const [gesture, took] of Object.entries(made?.times ?? {})) (pooled[gesture] ??= []).push(...took);
      }
      const times = Object.fromEntries(Object.entries(pooled).map(([gesture, took]) => [gesture, sum(took)]));
      note(OUT, name, 'times', times);
      console.log(`${said}: frame times`);
      console.table(times);
    }
    if (PASSES.includes('stills')) {
      const made = await round(way, size, 'stills');
      if (made) console.log(`${said}: ${made.stills} stills, no word lost`);
    }
    if (PASSES.includes('film')) {
      const made = await round(way, size, 'film');
      note(OUT, name, 'clips', made?.clips ?? {});
      for (const [gesture, { seconds, late }] of Object.entries(made?.clips ?? {})) {
        const wrong = makeClip(OUT, `${name}-${gesture}`);
        console.log(`${said}: ${gesture}, ${seconds.toFixed(2)} s, at most ${late} ms behind${wrong ? `. The frames only: ${wrong}` : ''}`);
      }
    }
    writeSheet(OUT);
  }
} finally {
  if (chrome) await stopOwnedChrome(chrome.port, chrome.pid);
}
console.log(`See ${join(OUT, 'index.html')}`);
if (failed.length) console.error(`Failed: ${failed.join('; ')}`);
// A round that was stopped can still hold a timer or a server.
process.exit(failed.length ? 1 : 0);
