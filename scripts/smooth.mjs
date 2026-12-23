// The same movements in Agility and in Fluid Editor, measured frame by frame and filmed.
//   node smooth.mjs --agility <dir> --fluid <dir> --out <dir> [--article article.json] [--rounds 3] [--film] [--only slow,fast,…]
//                   [--dpr 2] [--shots] [--bare]
// One headless Chrome, driven by DevTools with real mouse events, 60 steps a second along a hand's curve. The two
// editors take turns inside every round. A measuring run and a filming run are never the same run.
//   per frame: requestAnimationFrame gives the frame's time and where the pointer is; a message posted from it runs after
//   the frame is painted and reads where things stand, so nothing is laid out twice. The cost is kept beside the numbers.
//   The browser's own trace says which frames were drawn. --bare runs a drag with the trace alone, to see what we cost.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const args = process.argv.slice(2), opt = { rounds: '3', dpr: '2' };
for (let i = 0; i < args.length; i++) {
  const key = args[i].replace(/^--/, '');
  opt[key] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
}
const OUT = resolve(opt.out), AG = resolve(opt.agility), FL = resolve(opt.fluid), DPR = Number(opt.dpr);
mkdirSync(OUT, { recursive: true });
const W = 1440, H = 900, STEP = 1000 / 60, AG_PORT = 18611, FL_PORT = 18612;
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const now = () => performance.timeOrigin + performance.now();
const { freePort, startChrome, stopOwnedChrome } = await import(pathToFileURL(join(AG, 'scripts/lib/chrome.mjs')).href);

// ---------- the page, the same in both ----------
const WORDS = ['A quiet day by the water', 'By nine the wind has gone, and the water lies so still that the hills stand in it twice.',
  'We leave the oars in the boat and let it drift. Nobody says anything for a while, and that is how we want it to be.',
  'In the morning there will be coffee on the jetty, and a towel that never quite dries. But that is a long way off.'];
function filler() { // no picture given: a drawn one
  const w = 1000, h = 563, raw = Buffer.alloc((w * 3 + 1) * h); // Agility takes no SVG in a page
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const hill = y > 230 + 60 * Math.sin(x / 90) && y < 330, t = y / h; [90 + 150 * t, 110 + 90 * t, 145 + 20 * t].forEach((c, i) => { raw[y * (w * 3 + 1) + 1 + x * 3 + i] = hill ? c * 0.45 : c; }); }
  const chunk = (type, data) => { const t = Buffer.from(type), b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); t.copy(b, 4); data.copy(b, 8); b.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0, 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const at = (r) => ({ area: [r, 5, r + 1, 21] }), small = (r) => ({ area: [r, 1, r + 1, 9] }), ids = ['r1', 'r2', 'r3', 'r4', 'r5'];
  return { type: 'section', id: 's1', blocks: [{ id: 'r1', type: 'heading', level: 1, heading: WORDS[0] },
    { id: 'r2', type: 'paragraph', text: WORDS[1] }, { id: 'r3', type: 'paragraph', text: WORDS[2] },
    { id: 'r4', type: 'figure', src: `data:image/png;base64,${png.toString('base64')}`, alt: 'Hills behind a lake' },
    { id: 'r5', type: 'paragraph', text: WORDS[3] }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: {
    wide: { cols: 24, ref: true, places: Object.fromEntries(ids.map((id, i) => [id, at(i + 1)])) },
    compact: { cols: 8, pin: { by: 'owner', reason: 'Stack the blocks in reading order.' },
      places: Object.fromEntries(ids.map((id, i) => [id, small(i + 1)])) } },
  relations: [], article: true, compactOrder: 'article' } };
}
const section = opt.article ? JSON.parse(readFileSync(opt.article, 'utf8')).section : filler();
const word = (id) => { const b = section.blocks.find((x) => x.id === id); return b.heading ?? b.text; };
const picture = section.blocks.find((b) => b.id === 'r4');

// ---------- DevTools ----------
let tab;
async function openTab(port) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl), pending = new Map(), on = new Map(); let seq = 0;
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq, timer = setTimeout(() => { pending.delete(id); rej(new Error(`${method}: no answer in 30 s`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id) { pending.get(msg.id)?.(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    on.get(msg.method)?.(msg.params);
  };
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  const wait = async (expression, what, ms = 20000) => {
    for (const end = Date.now() + ms; ;) {
      const v = await ev(expression).catch(() => false);
      if (v) return v;
      if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`);
      await sleep(50);
    }
  };
  return { send, ev, wait, on, close: () => ws.close() };
}

// ---------- the hand ----------
// Every event is sent on its own time, counted from the press, and none waits for the one before.
let hold = { x: 0, y: 0 }; // where the hand is
const mouse = (type, x, y, extra = {}) => { hold = { x, y }; return tab.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !extra.buttons ? 'none' : 'left',
  clickCount: type === 'mouseMoved' ? 0 : 1, ...extra }); };
const jerk = (t) => t * t * t * (10 - 15 * t + 6 * t * t); // how fast a hand goes: slow, quick, slow
/** A hand from a to b: an arc, not a line, with a little unsteadiness that is the same each time. */
function hand(a, b, ms) {
  const n = Math.max(2, Math.round(ms / STEP)), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, bow = 0.09 * len, pts = [];
  for (let i = 1; i <= n; i++) {
    const s = jerk(i / n), arc = Math.sin(Math.PI * s) * bow, shake = i < n ? 0.7 * Math.sin(i * 1.7) * Math.sin(Math.PI * i / n) : 0;
    pts.push({ x: a.x + dx * s - dy / len * (arc + shake), y: a.y + dy * s + dx / len * (arc + shake) });
  }
  return pts;
}
/** Runs [ms, function] steps on the clock. */
async function onTheClock(steps) {
  const t0 = now() + 30, sent = [];
  for (const [at, go] of steps) {
    const left = t0 + at - now();
    if (left > 1) await sleep(left - 1);
    while (now() < t0 + at);
    sent.push(go());
  }
  await Promise.all(sent);
}
const drag = (a, b, ms, still = 120, end = 300) => [[0, () => mouse('mousePressed', a.x, a.y, { buttons: 1 })],
  ...hand(a, b, ms).map((p, i) => [still + i * STEP, () => mouse('mouseMoved', p.x, p.y, { buttons: 1 })]),
  [still + ms + end, () => mouse('mouseReleased', b.x, b.y)]];
const click = (at, p, count = 1) => [[at, () => mouse('mousePressed', p.x, p.y, { buttons: 1, clickCount: count })],
  [at + 70, () => mouse('mouseReleased', p.x, p.y, { clickCount: count })]];
const twice = (at, p) => [...click(at, p), ...click(at + 160, p, 2)];
const letter = (at, ch) => { const key = { key: ch, code: ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) };
  return [[at, () => tab.send('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, ...key })], [at + 40, () => tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })]]; };

// ---------- the recorder, in the page ----------
const RECORDER = `(${function install() {
  const frame = document.getElementById('site-frame'), inner = frame?.contentDocument, docs = [document, ...(inner ? [inner] : [])];
  const off = () => { const r = frame?.getBoundingClientRect(); return r ? { x: r.x + frame.clientLeft, y: r.y + frame.clientTop } : { x: 0, y: 0 }; };
  const at = (el, o = off()) => { const r = el.getBoundingClientRect(), k = el.ownerDocument === document ? { x: 0, y: 0 } : o;
    return [r.x + k.x, r.y + k.y, r.width, r.height].map((n) => Math.round(n * 100) / 100); };
  const find = (selector) => { for (const d of docs) { const el = d.querySelector(selector); if (el) return el; } return null; };
  const name = (el) => { const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return `${el.localName}${el.id ? `#${el.id}` : ''}${el.dataset?.slot ? `[${el.dataset.slot}]` : ''}${el.dataset?.blockId ? `<${el.dataset.blockId}>` : ''}${c ? `.${c}` : ''}`; };
  const LOOK = ['outlineColor', 'outlineWidth', 'outlineStyle', 'borderTopColor', 'boxShadow', 'opacity', 'backgroundColor', 'transform'];
  const seen = (el) => { const b = el.getBoundingClientRect(); if (b.width < 1 || b.height < 1) return false;
    return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true; };
  const paints = (el) => { const s = el.ownerDocument.defaultView.getComputedStyle(el);
    return s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.backgroundImage !== 'none' || s.boxShadow !== 'none' || (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) > 0)
      || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || el.localName === 'svg' || el.localName === 'img' || [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()); };
  window.__smooth = { off, at, find,
    /** @param {Record<string, string>} things name to selector */
    start(things, cursor) {
      const rec = { frames: [], inputs: [], looks: [], came: [], went: [], cost: 0, moving: {}, things: Object.keys(things) }, was = new WeakMap(), boxes = new WeakMap(), lastLook = {};
      let pointer = null, dirty = new Set(), live = true, o = off();
      const abs = (w, t) => w.performance.timeOrigin + t, outs = [];
      for (const d of docs) {
        const w = d.defaultView;
        const input = (e) => { if (!e.isTrusted) return; const k = d === document ? { x: 0, y: 0 } : o;
          if (e.clientX !== undefined) pointer = [e.clientX + k.x, e.clientY + k.y];
          if (e.type !== 'pointermove') { rec.inputs.push([e.type, abs(w, e.timeStamp)]); console.timeStamp(`smooth:${e.type}`); } };
        for (const type of ['pointerdown', 'pointermove', 'pointerup', 'keydown']) { w.addEventListener(type, input, true); outs.push(() => w.removeEventListener(type, input, true)); }
        // What can be seen is known beforehand, so a thing that was there is not taken for one that came.
        for (const el of d.querySelectorAll('body *')) { const v = seen(el); was.set(el, v); if (v) boxes.set(el, at(el, o)); }
        const mo = new w.MutationObserver((list) => { for (const m of list) { if (m.target.id === '__hand') continue; if (m.type === 'childList') { for (const n of m.addedNodes) if (n.nodeType === 1) dirty.add(n);
          for (const n of m.removedNodes) if (n.nodeType === 1) dirty.add(n); } else if (m.target.nodeType === 1) dirty.add(m.target); } });
        mo.observe(d.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-selected', 'aria-hidden', 'open', 'data-low', 'data-grid-is-visible', 'data-said'] });
        outs.push(() => mo.disconnect());
      }
      let hand = null;
      if (cursor) { hand = document.createElement('div'); hand.id = '__hand'; hand.setAttribute('popover', 'manual');
        hand.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:26px;height:32px;margin:0;pointer-events:none;z-index:2147483647;background:none;border:0;overflow:visible';
        hand.innerHTML = '<svg width="26" height="32" viewBox="0 0 26 32" style="overflow:visible"><circle cx="2" cy="2" r="17" fill="rgba(255,120,0,.35)" style="display:none"/><path d="M2 2v22l5.5-5 3.6 8.4 4-1.8-3.6-8.2H19z" fill="#111" stroke="#fff" stroke-width="1.8"/></svg>';
        document.documentElement.append(hand); hand.showPopover?.();
        const place = (e) => { const k = e.view === window ? { x: 0, y: 0 } : o; hand.style.transform = `translate(${e.clientX + k.x - 2}px,${e.clientY + k.y - 2}px)`;
          hand.querySelector('circle').style.display = e.buttons ? '' : 'none'; };
        for (const d of docs) for (const t of ['pointerdown', 'pointermove', 'pointerup']) { d.defaultView.addEventListener(t, place, true); outs.push(() => d.defaultView.removeEventListener(t, place, true)); }
      }
      const post = new MessageChannel();
      let head = null;
      const tell = (list, t, el, rect) => { if (list.length < 400) list.push([t, name(el), rect, el.getAnimations?.({ subtree: true }).length ?? 0]); };
      post.port1.onmessage = () => { if (!live) return; const c0 = performance.now(); o = off(); const t = performance.timeOrigin + c0, got = [];
        for (const key of rec.things) { const el = find(things[key]); if (!el || !seen(el)) { got.push(null); continue; }
          got.push(at(el, o)); const s = el.ownerDocument.defaultView.getComputedStyle(el), look = LOOK.map((k) => s[k]).join('|');
          if (lastLook[key] !== undefined && lastLook[key] !== look) rec.looks.push([t, key, lastLook[key], look]); lastLook[key] = look; }
        if (dirty.size) { const list = [...dirty]; dirty = new Set(); let n = 0; const fresh = new Set();
          for (const root of list) { if (root.id === '__hand' || root.closest?.('#__hand')) continue;
            for (const el of [root, ...root.querySelectorAll('*')]) { if (++n > 700) break; if (fresh.has(el)) continue; fresh.add(el);
              const v = el.isConnected && seen(el), before = was.get(el) ?? false; if (v === before) continue; was.set(el, v);
              if (v) { if (paints(el)) { const r = at(el, o); boxes.set(el, r); tell(rec.came, t, el, r); } } else tell(rec.went, t, el, boxes.get(el) ?? null); } } }
        const d = inner && inner.activeElement && inner.activeElement !== inner.body ? inner : document, a = d.activeElement;
        const run = docs.flatMap((x) => x.getAnimations().filter((an) => an.playState === 'running' && an.timeline === x.timeline));
        rec.frames.push({ f: head.f, p: head.p, t, b: got, s: [scrollY, inner ? Math.round(inner.defaultView.scrollY * 10) / 10 : 0], e: a?.localName === 'textarea' ? a.value.length : a?.isContentEditable ? a.textContent.length : null, n: run.length });
        for (const an of run) { const key = `${an.effect?.target ? name(an.effect.target) : '?'} ${an.transitionProperty ?? an.animationName ?? ''}`; rec.moving[key] ??= [t, t]; rec.moving[key][1] = t; }
        rec.cost += performance.now() - c0 + head.c; };
      const tick = (f) => { if (!live) return; const c0 = performance.now(); requestAnimationFrame(tick); head = { f: performance.timeOrigin + f, p: pointer, c: 0 }; post.port2.postMessage(0); head.c = performance.now() - c0; };
      requestAnimationFrame(tick);
      this.stop = () => { live = false; for (const f of outs) f(); hand?.remove(); return rec; };
    } };
}})()`;

// ---------- the two editors ----------
const at = (selector, fx = 0.5, fy = 0.5) => tab.ev(`(() => { const el = __smooth.find(${JSON.stringify(selector)}); if (!el) return null; const [x, y, w, h] = __smooth.at(el);
  return { x: x + w * ${fx}, y: y + h * ${fy}, box: [x, y, w, h] }; })()`);
const need = async (selector, fx, fy) => { const p = await at(selector, fx, fy); if (!p) throw new Error(`${selector} is not on the page`); return p; };
let placed = null, seen = {}; // where Agility drew the five blocks
const editors = {
  Agility: {
    block: (id) => `bp-agility [data-block-id="${id}"]`, ghost: '[data-slot=agility-ghost]', corner: (id) => `bp-agility [data-block-id="${id}"] [data-resize=se]`,
    async open() {
      await tab.wait(`document.querySelector('bp-agility')?.readOnly !== true && !document.querySelector('bp-agility[saving], bp-agility[draft-unsaved]')`, 'the last save', 5000).catch(() => {});
      await leave();
      const put = await fetch(`http://127.0.0.1:${AG_PORT}/api/draft`, { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
      if (put.status !== 200) throw new Error(`Agility took no page: ${put.status} ${await put.text()}`);
      await tab.send('Page.navigate', { url: `http://127.0.0.1:${AG_PORT}/` });
      await tab.wait(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false && [...document.querySelectorAll('bp-agility img')].some((i) => i.naturalWidth)`, 'Agility').catch(async (e) => { throw new Error(`${e.message}: ${await tab.ev(`JSON.stringify({ at: location.href, state: document.readyState, readOnly: document.querySelector('bp-agility')?.readOnly, pictures: [...document.querySelectorAll('bp-agility img')].map((i) => i.naturalWidth), says: document.body.innerText.slice(0, 500) })`).catch((x) => x.message)}`); });
      await tab.ev('try { sessionStorage.clear() } catch {}');
    },
    scroll: (dy) => tab.ev(`scrollBy({ top: ${dy}, behavior: 'instant' }), true`),
    add: '[data-slot=agility-block-popover] ui-popover-trigger button',
    tile: () => tab.ev(`(() => { const all = [...document.querySelectorAll('[data-slot=agility-block-palette] li [data-slot=button]')].filter((b) => b.getBoundingClientRect().width);
      const b = all.find((x) => /^(paragraph|text)$/i.test(x.textContent.trim())) ?? all[0]; if (!b) return null; const [x, y, w, h] = __smooth.at(b); return { x: x + w / 2, y: y + h / 2, says: b.textContent.trim() }; })()`),
    blocks: 'bp-agility [data-block-id]',
  },
  Fluid: {
    block: (id) => `.fe-block[data-block-id="${id}"]`, ghost: '.fe-transform-indicator', corner: () => '.fe-handle[data-dir="se"]',
    async open() {
      await leave();
      await tab.send('Storage.clearDataForOrigin', { origin: `http://127.0.0.1:${FL_PORT}`, storageTypes: 'all' }); // no draft kept from the last run
      await tab.send('Page.navigate', { url: `http://127.0.0.1:${FL_PORT}/index.html` });
      await tab.wait(`!!window.fe && !!document.getElementById('site-frame')?.contentDocument?.querySelector('.fe-block')`, 'Fluid');
      const p = (id, tag = 'p') => ({ id, type: 'text', html: `<${tag} style="white-space:pre-wrap;">${word(id)}</${tag}>` });
      const lay = (area, z) => ({ desktop: { area, z, justify: 'flex-start', align: 'flex-start' }, mobile: { area: [z * 4 - 3, 2, z * 4 + 1, 10], z, justify: 'flex-start', align: 'flex-start' } });
      const model = (areas) => ({ version: 1, title: 'Lake', sections: [{ id: 'aaaaaaaaaaaaaaaaaaaaaaaa', theme: 'theme-white', height: 'small', valign: 'top', contentWidth: 'wide', halign: 'center', gap: 11,
        rows: { mobile: 30, desktop: Math.max(...areas.map((a) => a[2])) }, blocks: [p('r1', 'h1'), p('r2'), p('r3'),
          { id: 'r4', type: 'image', src: picture.src, alt: picture.alt, aspect: 1.7778, focal: [0.5, 0.5], mode: 'fill' }, p('r5')].map((b, i) => ({ ...b, layout: lay(areas[i], i + 1) })) }] });
      const load = (areas) => tab.ev(`fe.load(Object.assign(${JSON.stringify(model(areas))}, { header: fe.model.header }))`);
      // Each block is laid on the squares nearest to where Agility draws it.
      await load([[1, 6, 3, 22], [3, 6, 5, 22], [5, 6, 7, 22], [7, 6, 20, 22], [20, 6, 22, 22]]);
      const m = await tab.ev(`(() => { const m = fe.measure('aaaaaaaaaaaaaaaaaaaaaaaa'); return { l: m.colStart, r: m.colEnd, pitch: m.pitch, w: innerWidth }; })()`);
      const near = (list, v) => list.reduce((k, x, i) => (Math.abs(x - v) < Math.abs(list[k] - v) ? i : k), 0);
      let row = 1;
      const areas = ['r1', 'r2', 'r3', 'r4', 'r5'].map((id) => { const [x, , w, h] = placed[id], rows = Math.max(id === 'r1' ? 2 : 1, Math.round((h + 8) / m.pitch));
        const area = [row, near(m.l, x) + 1, row + rows, near(m.r, x + w) + 2]; row += rows; return area; });
      await load(areas);
      seen.fluidAreas = areas;
      await tab.wait(`[...document.getElementById('site-frame').contentDocument.querySelectorAll('.fe-block img')].some((i) => i.naturalWidth)`, "Fluid's picture");
      await tab.ev(`document.getElementById('site-frame').contentDocument.fonts.ready.then(() => true)`);
    },
    scroll: (dy) => tab.ev(`document.getElementById('site-frame').contentWindow.scrollBy({ top: ${dy}, behavior: 'instant' }), true`),
    add: 'button[data-sc="add-block"]',
    tile: () => tab.ev(`(() => { const all = [...document.querySelectorAll('#add-block-menu button[data-add]')].filter((b) => b.getBoundingClientRect().width);
      const b = all.find((x) => x.dataset.add === 'text') ?? all[0]; if (!b) return null; const [x, y, w, h] = __smooth.at(b); return { x: x + w / 2, y: y + h / 2, says: b.textContent.trim() }; })()`),
    blocks: '.fe-block[data-block-id]',
  },
};
const PICTURE_TOP = 330; // where the picture's top stands in the window when a movement begins

/** Off the page, and gone from it: a page with changes asks first, and a navigation sent meanwhile would be lost. */
async function leave() {
  await tab.send('Page.navigate', { url: 'about:blank' });
  await tab.wait(`location.href === 'about:blank' && document.readyState === 'complete'`, 'an empty page');
}
/** A place with nothing on it, left of the text. */
const nothing = (ed) => tab.ev(`(() => { const box = __smooth.at(__smooth.find(${JSON.stringify(ed.block('r3'))}));
  for (let y = 300; y < 860; y += 40) for (const x of [box[0] - 60, box[0] - 110, 60, 30, 1400]) { let el = document.elementFromPoint(x, y); if (!el) continue;
    if (el.id === 'site-frame') { const o = __smooth.off(); el = el.contentDocument.elementFromPoint(x - o.x, y - o.y); }
    if (el && !el.closest('button, a, input, [data-block-id], .fe-block, [popover], .top, header, .inspector')) return { x, y, on: el.localName + '.' + (el.className || el.dataset.slot || '') }; } return null; })()`);

// Each movement: `ready` brings the page to where it begins and gives the steps; the recording is of the steps alone.
const MOVES = {
  slow: async (ed) => { const a = await need(ed.block('r4'), 0.42, 0.3); return { steps: drag(a, { x: a.x + 70, y: a.y - 250 }, 2000), after: 1000 }; },
  fast: async (ed) => { const a = await need(ed.block('r4'), 0.42, 0.3); return { steps: drag(a, { x: a.x + 70, y: a.y - 250 }, 420), after: 1000 }; },
  corner: async (ed) => {
    const c = await need(ed.block('r4'), 0.42, 0.3); await onTheClock(click(0, c)); await sleep(700);
    const p = await need(ed.corner('r4'));
    if (p.y > H - 12) { await ed.scroll(p.y - H + 60); await sleep(300); }
    const a = await need(ed.corner('r4')); return { steps: drag(a, { x: a.x - 240, y: a.y - 135 }, 1300), after: 1000 };
  },
  write: async (ed) => {
    const one = await need(ed.block('r2'), 0.3, 0.5), two = await need(ed.block('r3'), 0.3, 0.4);
    await mouse('mouseMoved', one.x, one.y); await sleep(200); await onTheClock(twice(0, one)); await sleep(900);
    return { from: two, steps: [...twice(0, two), ...[...'now and'].flatMap((c, i) => letter(700 + i * 130, c))], after: 1000 };
  },
  choose: async (ed) => {
    const a = await need(ed.block('r4'), 0.42, 0.3), b = await nothing(ed); if (!b) throw new Error('no empty place found'); seen[`empty ${ed.name}`] = b.on;
    return { from: a, steps: [...click(0, a), ...hand(a, b, 500).map((p, i) => [700 + i * STEP, () => mouse('mouseMoved', p.x, p.y)]), ...click(1500, b)], after: 900 };
  },
  add: async (ed) => {
    await ed.scroll(-3000); await sleep(300); // where + Block is
    const over = await need(ed.block('r3'), 0.5, 0.5); await mouse('mouseMoved', over.x, over.y); await sleep(400);
    const a = await need(ed.add); let tile;
    return { from: a, steps: [...click(0, a), [900, async () => { tile = await ed.tile(); seen[`tile ${ed.name}`] = tile?.says; }], [1150, () => tile && mouse('mouseMoved', tile.x, tile.y)],
      [1500, () => tile && mouse('mousePressed', tile.x, tile.y, { buttons: 1 })], [1570, () => tile && mouse('mouseReleased', tile.x, tile.y)]], after: 1300 };
  },
};
const NAMES = opt.only ? String(opt.only).split(',') : Object.keys(MOVES);

async function prepare(ed, move) {
  await ed.open();
  await tab.ev(RECORDER);
  await sleep(500);
  if (ed.name === 'Agility' && !placed) placed = Object.fromEntries(await Promise.all(['r1', 'r2', 'r3', 'r4', 'r5'].map(async (id) => [id, (await need(ed.block(id))).box])));
  const pic = await need(ed.block('r4'));
  await ed.scroll(pic.box[1] - PICTURE_TOP);
  await sleep(300);
  const { steps, after, from } = await MOVES[move](ed);
  // The hand is already there, so what a pointer over the thing shows is there before we begin.
  const first = from ?? { x: 0, y: 0 };
  if (from) await mouse('mouseMoved', first.x, first.y);
  else { const c = await need(move === 'corner' ? ed.corner('r4') : ed.block('r4'), move === 'corner' ? 0.5 : 0.42, move === 'corner' ? 0.5 : 0.3); await mouse('mouseMoved', c.x, c.y); }
  await sleep(700);
  return { steps, after };
}
const things = (ed) => ({ picture: ed.block('r4'), ghost: ed.ghost, r1: ed.block('r1'), r2: ed.block('r2'), r3: ed.block('r3'), r5: ed.block('r5') });

// ---------- the browser's own trace ----------
async function traced(go) {
  const events = []; let done;
  const ended = new Promise((r) => { done = r; });
  tab.on.set('Tracing.dataCollected', ({ value }) => { for (const e of value) if (KEEP.has(e.name)) events.push(e); });
  tab.on.set('Tracing.tracingComplete', () => done());
  await tab.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'devtools.timeline.frame'] } });
  const value = await go();
  await tab.send('Tracing.end'); await ended;
  return { value, events };
}
const KEEP = new Set(['DrawFrame', 'DroppedFrame', 'BeginFrame', 'TimeStamp', 'Layout', 'UpdateLayoutTree', 'FunctionCall', 'Paint', 'EventDispatch', 'FireAnimationFrame', 'RunTask', 'Layerize', 'Commit', 'PrePaint']);
function readTrace(events, from, to) { // from, to: names of our marks
  const marks = events.filter((e) => e.name === 'TimeStamp' && String(e.args?.data?.message).startsWith('smooth:')).map((e) => [e.args.data.message.slice(7), e.ts, e.pid, e.tid]);
  const a = marks.find(([n]) => n === from), b = marks.filter(([n]) => n === to).at(-1);
  if (!a || !b) return null;
  const inside = events.filter((e) => e.ts >= a[1] && e.ts <= b[1]), mine = inside.filter((e) => e.pid === a[2] && e.tid === a[3]);
  const drawn = [...new Set(events.filter((e) => e.name === 'DrawFrame' && e.pid === a[2] && e.ts >= a[1] && e.ts <= b[1]).map((e) => e.ts))].sort((x, y) => x - y);
  const sum = (name) => Math.round(mine.filter((e) => e.name === name && e.dur).reduce((n, e) => n + e.dur, 0) / 100) / 10;
  const tasks = mine.filter((e) => e.name === 'RunTask' && e.dur).map((e) => e.dur / 1000);
  return { ms: Math.round((b[1] - a[1]) / 1000), drawn: drawn.length, longestBetweenDrawn: Math.round(Math.max(0, ...drawn.slice(1).map((t, i) => t - drawn[i])) / 100) / 10,
    longestTask: Math.round(Math.max(0, ...tasks) * 10) / 10, layoutMs: sum('Layout'), styleMs: sum('UpdateLayoutTree'), paintMs: sum('Paint') };
}

// ---------- runs ----------
const runs = [];
async function measure(name, move, round, bare = false) {
  const ed = editors[name], load = loadavg()[0], { steps, after } = await prepare(ed, move);
  await tab.ev(bare ? `for (const w of [window, document.getElementById('site-frame')?.contentWindow]) if (w) for (const t of ['pointerdown', 'pointerup']) w.addEventListener(t, () => console.timeStamp('smooth:' + t), true); true`
    : `__smooth.start(${JSON.stringify(things(ed))}); true`);
  await sleep(250);
  const { events } = await traced(async () => { await onTheClock(steps); await sleep(after); });
  const rec = bare ? null : await tab.ev('__smooth.stop()');
  if (opt.shots) await shot(`${name}-${move}-${round}-after`);
  runs.push({ editor: name, move, round, bare, load: Math.round(load * 100) / 100, at: new Date().toISOString(), trace: readTrace(events, 'pointerdown', 'pointerup'), rec });
  console.log(`${name} ${move} ${bare ? 'bare' : round}: load ${load.toFixed(1)}, ${rec ? `${rec.frames.length} frames, ${(rec.cost / rec.frames.length).toFixed(2)} ms each to measure` : 'trace alone'}; trace ${JSON.stringify(runs.at(-1).trace)}`);
}
async function shot(name) {
  const { data } = await tab.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  writeFileSync(join(OUT, `${name}.jpg`), Buffer.from(data, 'base64'));
}
async function film(name, move) {
  const ed = editors[name], { steps, after } = await prepare(ed, move), dir = join(OUT, 'film', `${name}-${move}`);
  mkdirSync(dir, { recursive: true });
  await tab.ev(`__smooth.start(${JSON.stringify(things(ed))}, true); true`);
  const frames = [];
  tab.on.set('Page.screencastFrame', ({ data, metadata, sessionId }) => { tab.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); frames.push([metadata.timestamp * 1000, data]); });
  await tab.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await mouse('mouseMoved', hold.x + 0.5, hold.y); // so the drawn hand stands where the hand is
  await sleep(350);
  const t0 = now(); await onTheClock(steps); await sleep(after);
  await tab.send('Page.stopScreencast');
  const rec = await tab.ev('__smooth.stop()'), press = rec.inputs.find(([n]) => n === 'pointerdown')?.[1] ?? t0;
  const list = frames.map(([t, data], i) => { const file = `${String(i).padStart(4, '0')}.jpg`; writeFileSync(join(dir, file), Buffer.from(data, 'base64')); return { file, ms: Math.round((t - press) * 10) / 10 }; });
  writeFileSync(join(dir, 'frames.json'), JSON.stringify({ editor: name, move, press, inputs: rec.inputs.map(([n, t]) => [n, t - press]), frames: list }));
  const span = (list.at(-1).ms - list[0].ms) / 1000;
  console.log(`film ${name} ${move}: ${list.length} pictures in ${span.toFixed(1)} s`);
}

/** The thin line under the two pictures, drawn by the same browser. */
async function labels() {
  for (const [slow, more] of [[1, ''], [4, ', a quarter of the speed']]) {
    const half = (n) => `<div style="flex:1;text-align:center">${n}<span style="color:#767676">${more}</span></div>`;
    await tab.send('Page.navigate', { url: `data:text/html,${encodeURIComponent(`<!doctype html><meta charset=utf-8><body style="margin:0;height:40px;display:flex;align-items:center;background:#fff;color:#111;font:500 20px/1 system-ui">${half('Agility')}${half('Fluid')}${opt.made ? `<div style="position:absolute;right:12px;font-size:13px;color:#767676">${opt.made}</div>` : ''}`)}` });
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 40, deviceScaleFactor: 1, mobile: false }); await sleep(400);
    const { data } = await tab.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUT, `label-${slow}.png`), Buffer.from(data, 'base64'));
  }
}

// ---------- go ----------
const servers = [];
const serve = (dir, argv) => { const child = spawn(process.execPath, argv, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] }); servers.push(child); return child; };
const up = async (url) => { for (let i = 0; i < 100; i++) { if (await fetch(url).then((r) => r.ok, () => false)) return; await sleep(150); } throw new Error(`${url} does not answer`); };
for (const port of [AG_PORT, FL_PORT]) if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) throw new Error(`port ${port} is taken`);
let port, pid, failed = 0;
const save = () => writeFileSync(join(OUT, `runs${opt.tag ? `-${opt.tag}` : ''}.json`), JSON.stringify({ viewport: [W, H, DPR], placed, seen, runs }));
try {
  serve(AG, ['scripts/dev.mjs', '--port', String(AG_PORT)]); serve(FL, ['scripts/serve.mjs', String(FL_PORT)]);
  await up(`http://127.0.0.1:${AG_PORT}/api/draft`); await up(`http://127.0.0.1:${FL_PORT}/index.html`);
  if (opt['check-page']) { const put = await fetch(`http://127.0.0.1:${AG_PORT}/api/draft`, { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
    console.log(`Agility answers ${put.status} to the page ${put.ok ? '' : await put.text()}`); throw new Error('no browser asked for: only the page was checked'); }
  port = await freePort(); pid = await startChrome(port, { mouse: true });
  tab = await openTab(port);
  for (const [name, ed] of Object.entries(editors)) ed.name = name;
  await tab.send('Page.enable'); await tab.send('Runtime.enable');
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { sessionStorage.clear(); localStorage.clear(); } catch {}' }); // nothing kept from the last run
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await tab.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
  console.log(`Chrome ${(await tab.send('Browser.getVersion')).product}, ${W} × ${H} at ${DPR}x, load ${loadavg().map((n) => n.toFixed(1)).join(' ')}`);
  const attempt = async (what, go) => { try { await go(); } catch (e) { failed++; console.log(`FAILED ${what}: ${e.message}`); if (opt.shots) await shot(`failed-${what.replace(/\W+/g, '-')}`).catch(() => {}); } };
  const both = Object.keys(editors);
  await attempt('Agility first look', async () => { await prepare(editors.Agility, 'slow'); if (opt.shots) await shot('Agility-start'); });
  await attempt('Fluid first look', async () => { await prepare(editors.Fluid, 'slow'); if (opt.shots) await shot('Fluid-start'); });
  for (let round = 1; round <= Number(opt.rounds); round++) {
    for (const move of NAMES) for (const name of round % 2 ? both : [...both].reverse()) await attempt(`${name} ${move} ${round}`, () => measure(name, move, round));
    save();
  }
  if (opt.bare) for (const name of both) await attempt(`${name} bare`, () => measure(name, 'slow', 0, true));
  if (opt.film) { await tab.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    for (const move of NAMES) for (const name of both) await attempt(`${name} film ${move}`, () => film(name, move)); }
  if (opt.film) await labels();
  console.log(`load at the end ${loadavg().map((n) => n.toFixed(1)).join(' ')}; seen ${JSON.stringify(seen)}`);
} finally {
  save();
  try { tab?.close(); } catch {}
  if (port) await stopOwnedChrome(port, pid).catch((e) => console.log(`Chrome: ${e.message}`));
  for (const child of servers) child.kill();
}
process.exitCode = failed ? 1 : 0;
