import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openPage } from '../judge/browser/cdp.mjs';
import { FRAMES, measurePage } from '../judge/browser/measure.mjs';
import { judge } from '../judge/judge.mjs';
import { blockLabel, effectiveFrame, resolvePlaces, tokenVar } from '../src/canvas/grid.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';
import {
  assetDocument, escapeHtml, injectBarkui, loadBarkuiAssets, resolveAsset, safePageUrl, stylesheets, withAssetBase,
} from './lib/barkui-serve.mjs';
import { chromeUp, findChrome, profileDir, startChrome } from './lib/chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const PARTS = ['button', 'segmented-control', 'toolbar', 'text-field', 'textarea'];
const BREAKPOINT = 768;
const HTML = 'text/html; charset=utf-8';

/** @param {import('../src/model/types.js').Block} block */
function liveBlock(block) {
  const mark = `data-block="${escapeHtml(block.id)}"`;
  if (block.type === 'action') {
    const { href, text } = block;
    const url = typeof href === 'string' && !/[\s\\\p{Cc}]/u.test(href)
      && (/^(#|\/(?!\/))/.test(href) || /^https?:\/\/[^/]/i.test(href) && URL.canParse(href)) ? href : '#';
    const label = typeof text === 'string' ? text : blockLabel(block);
    return `<a ${mark} data-slot="agility-action" href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
  }
  if (block.type === 'heading' || typeof block.heading === 'string') {
    const raw = typeof block.level === 'number' ? block.level : 2;
    const level = Math.min(6, Math.max(1, Math.round(raw)));
    return `<h${level} ${mark}>${escapeHtml(block.heading ?? block.text ?? blockLabel(block))}</h${level}>`;
  }
  if (block.type === 'figure' || block.type === 'image') {
    const src = safePageUrl(block.src, true);
    const img = src && `<img ${mark} src="${escapeHtml(src)}" alt="${escapeHtml(block.alt ?? '')}">`;
    return `<figure${img ? '' : ` ${mark}`}>${img}<figcaption>` +
      `${escapeHtml(block.caption ?? block.text ?? blockLabel(block))}</figcaption></figure>`;
  }
  const text = typeof block.text === 'string' ? escapeHtml(block.text)
    : typeof block.content === 'string' ? escapeHtml(block.content) : escapeHtml(blockLabel(block));
  return `<p ${mark}>${text}</p>`;
}

/** @param {import('../src/model/types.js').Section} section */
function frameCss(section, frameName) {
  const frame = section.layout.frames[effectiveFrame(section, frameName)];
  const places = resolvePlaces(section, frameName);
  let next = Math.max(1, ...Object.values(places).map(({ area }) => area[2]));
  const rules = section.blocks.map(({ id }, i) => {
    const place = Object.hasOwn(places, id) ? places[id] : undefined;
    const [r0, c0, r1, c1] = place?.area ?? [next, 1, ++next, frame.cols + 1];
    const item = `.canvas > :nth-child(${i + 1})`;
    const focal = (place?.focal ?? [0.5, 0.5]).map((value) => `${Math.round(value * 100)}%`).join(' ');
    return `${item}{grid-area:${r0}/${c0}/${r1}/${c1};z-index:${place?.z ?? 'auto'}}` +
      `${item} img{object-position:${focal}}`;
  });
  return `.canvas{--agility-cols:${frame.cols}}\n${rules.join('\n')}`;
}

function renderLive(section, frame, css, links) {
  const layout = frame === 'compact' || frame === 'wide' ? frameCss(section, frame)
    : `${frameCss(section, 'compact')}\n@media (min-width:${BREAKPOINT}px){${frameCss(section, 'wide')}}`;
  const style = `${css}
.canvas { --agility-row: ${tokenVar(section.layout.grid.row, 'row-m')};
  --agility-gap: ${tokenVar(section.layout.grid.gap, 'gap-m')}; }
main[data-live] [data-slot=agility-block] { cursor: auto; }
main[data-live] a[data-slot="agility-action"] { text-wrap: pretty; }
${layout}`;
  const id = escapeHtml(section.id);
  const blocks = section.blocks.map((block) => `<div data-slot="agility-block">${liveBlock(block)}</div>`).join('\n');
  const body = `<main data-live><section data-section="${id}" data-slot="agility-canvas" id="${id}" class="canvas">
${blocks}
</section></main>`;
  return assetDocument(body, { css: style, links });
}

export async function stopOwnedChrome(port, pid) {
  try {
    if (!pid) return;
    const signal = (name) => {
      try { process.kill(-pid, name); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    signal('SIGTERM');
    for (let i = 0; i < 50; i++) {
      try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
      await new Promise((done) => setTimeout(done, 100));
    }
    signal('SIGKILL');
  } finally {
    await rm(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  }
}

async function captureCanvases(origin, port, section) {
  const page = await openPage(port);
  try {
    const url = `${origin}/`;
    const nav = await page.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(nav.errorText);
    const until = Date.now() + 10000;
    const ready = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
      && !!document.querySelector('bp-agility')?.section`;
    while (!(await page.evaluate(ready).catch(() => false))) {
      if (Date.now() > until) throw new Error('Editor did not load.');
      await new Promise((done) => setTimeout(done, 50));
    }
    return await page.evaluate(`(() => {
      const el = document.querySelector('bp-agility');
      const section = ${JSON.stringify(section)};
      el.section = section;
      const styles = Array.from(document.querySelectorAll('link[rel=stylesheet], style'), (n) => n.outerHTML).join('');
      const frames = {};
      for (const frame of ['compact', 'wide']) {
        el.frame = frame;
        const canvas = el.querySelector('[data-slot=agility-canvas]').cloneNode(true);
        canvas.dataset.section = section.id;
        for (const item of canvas.children) {
          const content = item.querySelector('figure > img') ?? item.firstElementChild;
          content.dataset.block = item.dataset.blockId;
        }
        const surface = el.cloneNode(false);
        surface.append(canvas);
        frames[frame] = surface.outerHTML;
      }
      return { styles, frames };
    })()`);
  } finally {
    await page.close();
  }
}

export async function prove(origin, { section, rev }, frames = FRAMES) {
  const liveUrl = `${origin}/live`;
  const live = await fetch(liveUrl);
  if (!live.ok || live.headers.get('etag') !== `"${rev}"`) {
    throw new Error('Draft changed since the last check. Run Check page again.');
  }
  const probe = createServer();
  const port = await listen(probe, 0);
  await new Promise((done) => probe.close(done));
  if (await chromeUp(port)) throw new Error('Chrome port is in use.');

  const dir = await mkdtemp(join(tmpdir(), 'agility-proof-'));
  let pid;
  try {
    pid = await startChrome(port);
    const filename = join(dir, 'live.html');
    await writeFile(filename, withAssetBase(await live.text(), origin));
    const { styles, frames: canvases } = await captureCanvases(origin, port, section);
    const snapshot = await measurePage(filename, { port, frames, docId: 'm1' });
    const canvasFrames = {};
    for (const [frame, markup] of Object.entries(canvases)) {
      const sizes = frames.filter(({ w }) => (w < BREAKPOINT) === (frame === 'compact'));
      const file = join(dir, `${frame}.html`);
      await writeFile(file, withAssetBase(assetDocument(`<main>${markup}</main>`, { links: styles }), origin));
      const canvas = await measurePage(file, { port, frames: sizes });
      for (const { name, w } of sizes) {
        const measured = canvas.frames[name][w];
        const from = measured.sections[section.id];
        const to = snapshot.frames[name][w].sections[section.id];
        if (from && to) {
          for (const box of measured.boxes) { box.x += to.x - from.x; box.y += to.y - from.y; }
        }
        (canvasFrames[name] ??= {})[w] = measured;
      }
    }
    return { bundle: judge({ ...snapshot, rev, canvas_frames: canvasFrames }), liveUrl };
  } finally {
    try { await stopOwnedChrome(port, pid); } finally { await rm(dir, { recursive: true, force: true }); }
  }
}

function sectionError(section) {
  const validId = (id) => typeof id === 'string' && id.trim() && !Object.hasOwn(Object.prototype, id);
  if (!validId(section?.id)) return 'The section needs an ID.';
  if (!Array.isArray(section.blocks)) return 'Blocks must be a list.';
  const ids = section.blocks.map((block) => block?.id);
  if (!ids.every(validId) || new Set(ids).size !== ids.length) return 'Blocks need unique IDs.';
  return validateSection(section)[0]?.message;
}

function listen(server, port) {
  return new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      done(/** @type {import('node:net').AddressInfo} */ (server.address()).port);
    });
  });
}

export async function startDevServer(port = 4173) {
  const assets = loadBarkuiAssets(ROOT, PARTS);
  const index = injectBarkui(await readFile(join(ROOT, 'index.html'), 'utf8'), assets);
  const css = (await readFile(join(ROOT, 'src/chrome/layout.css'), 'utf8')).replaceAll('bp-agility', 'main[data-live]');
  const liveLinks = stylesheets(assets.baseCss);
  let draft = { section: createM1Page(), rev: '1' };
  const update = (section) => (draft = { section, rev: String(Number(draft.rev) + 1) });
  const server = createServer(async (req, res) => {
    const send = (status, body, type, headers = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
      res.end(body);
    };
    const json = (status, value) => send(status, JSON.stringify(value), 'application/json; charset=utf-8');
    try {
      const { pathname, searchParams } = new URL(req.url, origin);
      if (req.method === 'GET') {
        if (pathname === '/' || pathname === '/index.html') return send(200, index, HTML);
        if (pathname === '/live') return send(200, renderLive(draft.section, searchParams.get('frame'), css, liveLinks),
          HTML, { etag: `"${draft.rev}"`, 'content-security-policy': "script-src 'none'" });
        if (pathname === '/api/draft') return json(200, draft);
        const asset = resolveAsset(assets, pathname);
        if (asset) return send(200, asset.body, asset.type);
      }
      if (req.method === 'PUT' && pathname === '/api/draft') {
        let body;
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          body = JSON.parse(Buffer.concat(chunks).toString());
        } catch { return json(400, { error: 'Invalid JSON.' }); }
        const section = body?.section ?? body;
        const error = sectionError(section);
        if (error) return json(400, { error });
        if (body?.section && body.rev !== undefined && body.rev !== draft.rev) {
          return json(409, { error: 'Draft changed.' });
        }
        return json(200, update(section));
      }
      if (req.method === 'POST' && pathname === '/api/reset') return json(200, update(createM1Page()));
      if (req.method === 'POST' && pathname === '/api/proof') {
        if (!findChrome()) return json(503, { error: 'No Chrome binary found to measure proof.' });
        return json(200, await prove(origin, draft));
      }
      return json(404, { error: 'Not found.' });
    } catch (error) {
      return json(500, { error: error.message });
    }
  });
  const origin = `http://127.0.0.1:${await listen(server, port)}`;
  return { url: `${origin}/`, close: () => new Promise((done) => server.close(done)) };
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2);
  const port = args.length ? Number(args[1]) : undefined;
  if (args.length && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]) || port > 65535)) {
    console.error('Usage: node scripts/dev.mjs [--port 4173]');
    process.exitCode = 1;
  } else {
    const server = await startDevServer(port);
    console.log(`Listening at ${server.url}`);
  }
}
