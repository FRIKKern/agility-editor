import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openPage } from '../judge/browser/cdp.mjs';
import { FRAMES, measurePage } from '../judge/browser/measure.mjs';
import { judge } from '../judge/judge.mjs';
import {
  assetDocument, injectBarkui, loadBarkuiAssets, MIME, PARTS, resolveAsset, stylesheets, withAssetBase,
} from './lib/barkui-serve.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import {
  BREAKPOINT, LIVE_CSS, liveEmptySection, liveProofInput, liveSurface, readerProofNotes, renderLive,
} from './lib/dev-live-page.mjs';
import { readDraftBody, readDraftJson, serverErrorWords } from './lib/draft.mjs';
import { START_IMAGE, startImage, startPage } from './lib/start-page.mjs';

export { stopOwnedChrome };

const ROOT = resolve(import.meta.dirname, '..');
const HTML = MIME['.html'];

async function captureCanvases(origin, port, { section, fields }) {
  const page = await openPage(port);
  try {
    const url = `${origin}/`;
    const nav = await page.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(nav.errorText);
    const until = Date.now() + 10000;
    const ready = `location.href === ${JSON.stringify(url)} && !!customElements.get('bp-agility')`;
    while (!(await page.evaluate(ready).catch(() => false))) {
      if (Date.now() > until) throw new Error('Editor did not load.');
      await new Promise((done) => setTimeout(done, 50));
    }
    const frames = await page.evaluate(`(async (section, fields) => {
  const { REFUSED_SLOT, renderCanvas, unshownFrame } = await import('/src/canvas/grid.js');
  const { liveReaderBlock } = await import('/src/model/reader-words.js');
  // The live page leaves individual gaps as empty cells and gives a wholly empty page a reader message.
  const gone = new Set(section.blocks.filter((block) => !liveReaderBlock(block, fields)).map(({ id }) => id));
  if (gone.size === section.blocks.length) return null;
  const el = document.createElement('bp-agility');
  document.body.append(el);
  el.section = section;
  const frames = {};
  for (const frame of ['compact', 'wide']) {
    el.frame = frame;
    const canvas = el.querySelector('[data-slot=agility-canvas]').cloneNode(false);
    // Take content and placement from the canvas renderer. Measure it with the published stylesheet.
    renderCanvas(canvas, section, frame, { selected: [], lifted: null, showTypeNames: false, fields });
    for (const chrome of canvas.querySelectorAll('[data-resize]')) chrome.remove();
    // The live page draws a refused picture's frame with words for readers, not the canvas's fix.
    const escape = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    for (const frame of canvas.querySelectorAll('[data-slot=' + REFUSED_SLOT + ']')) {
      const id = frame.closest('[data-block-id]')?.dataset.blockId;
      frame.outerHTML = unshownFrame(section.blocks.find((block) => block.id === id) ?? {}, escape);
    }
    for (const item of canvas.children) {
      if (gone.has(item.dataset.blockId)) {
        item.replaceChildren();
        continue;
      }
      const content = item.querySelector('figure > img') ?? item.firstElementChild;
      content.dataset.block = item.dataset.blockId;
    }
    frames[frame] = canvas.outerHTML;
  }
  return frames;
})(${JSON.stringify(section)}, ${JSON.stringify(fields)})`);
    if (frames) return frames;
    const empty = liveEmptySection(section);
    return { compact: empty, wide: empty };
  } finally {
    await page.close();
  }
}

export function judgeLivePage(snapshot, section) {
  return judge(liveProofInput(snapshot, section).input);
}

export async function prove(origin, { section, fields, rev }, frames = FRAMES, port = undefined) {
  const liveUrl = `${origin}/live`;
  const live = await fetch(liveUrl);
  if (!live.ok || live.headers.get('etag') !== `"${rev}"`) {
    throw new Error('Draft changed since the last check. Run Check page again.');
  }
  const ownChrome = port === undefined;
  if (ownChrome) {
    const probe = createServer();
    port = await listen(probe, 0);
    await new Promise((done) => probe.close(done));
    if (await chromeUp(port)) throw new Error('Chrome port is in use.');
  }

  const dir = await mkdtemp(join(tmpdir(), 'agility-proof-'));
  let pid, result;
  try {
    if (ownChrome) pid = await startChrome(port);
    const file = join(dir, 'live.html');
    await writeFile(file, withAssetBase(await live.text(), origin));
    const canvases = await captureCanvases(origin, port, { section, fields });
    const snapshot = await measurePage(file, { port, frames, docId: 'm1' });
    const canvasFrames = {};
    const liveBlocks = JSON.stringify(snapshot.blocks);
    const links = stylesheets(loadBarkuiAssets(ROOT, PARTS).baseCss);
    for (const [frame, markup] of Object.entries(canvases)) {
      const sizes = frames.filter(({ w }) => (w < BREAKPOINT) === (frame === 'compact'));
      if (!sizes.length) continue;
      const path = join(dir, `${frame}.html`);
      await writeFile(path, withAssetBase(assetDocument(liveSurface(markup), { css: LIVE_CSS, links }), origin));
      const { blocks, frames: canvas } = await measurePage(path, { port, frames: sizes });
      // A content mismatch leaves the proof incomplete.
      if (JSON.stringify(blocks) !== liveBlocks) continue;
      for (const { name, w } of sizes) {
        (canvasFrames[name] ??= {})[w] = canvas[name][w];
      }
    }
    const { input, findings } = liveProofInput({ ...snapshot, rev, canvas_frames: canvasFrames }, section);
    const bundle = judge(input);
    const skipped = bundle.laws.some(({ id, status }) => id === 'skipped-heading-level' && status === 'fail');
    result = { bundle, liveUrl, findings,
      ...readerProofNotes({ section, fields }, snapshot.blocks, skipped) };
  } finally {
    let cleanup;
    try { if (ownChrome) await stopOwnedChrome(port, pid); }
    catch (error) { cleanup = { error }; }
    try { await rm(dir, { recursive: true, force: true }); }
    catch (error) { cleanup ??= { error }; }
    if (result && cleanup) throw cleanup.error;
  }
  return result;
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

export async function startDevServer(port = 4173, runProof = prove) {
  const assets = loadBarkuiAssets(ROOT, PARTS);
  const index = injectBarkui(await readFile(join(ROOT, 'index.html'), 'utf8'), assets);
  const liveLinks = stylesheets(assets.baseCss);
  const image = startImage();
  // `start` marks a draft that is still the starting page, so Reset can skip its confirmation.
  const START = JSON.stringify(startPage());
  let draft = { section: startPage(), fields: [], rev: '1', start: true };
  const update = (section, fields = []) => (draft = {
    section, fields, rev: String(Number(draft.rev) + 1), start: !fields.length && JSON.stringify(section) === START,
  });
  const server = createServer(async (req, res) => {
    const send = (status, body, type, headers = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
      res.end(body);
    };
    const json = (status, value, headers = {}) => send(status, JSON.stringify(value), MIME['.json'], headers);
    try {
      const { pathname, searchParams } = new URL(req.url, origin);
      if (pathname === START_IMAGE && (req.method === 'GET' || req.method === 'HEAD')) {
        return send(200, image.body, image.type, { 'x-content-type-options': 'nosniff' });
      }
      if (req.method === 'GET') {
        if (pathname === '/' || pathname === '/index.html') return send(200, index, HTML);
        if (pathname === '/live') return send(200, renderLive(draft, searchParams.get('frame'), liveLinks),
          HTML, { etag: `"${draft.rev}"`, 'content-security-policy': "script-src 'none'" });
        if (pathname === '/api/draft') return json(200, draft);
        const asset = resolveAsset(assets, pathname);
        if (asset) return send(200, asset.body, asset.type);
      }
      if (req.method === 'PUT' && pathname === '/api/draft') {
        const parsed = await readDraftJson(req);
        if (parsed.error) {
          const headers = parsed.status === 413 && !req.complete ? { connection: 'close' } : undefined;
          return json(parsed.status, { error: parsed.error }, headers);
        }
        const { body } = parsed;
        const { error, section, fields } = readDraftBody(body, draft.fields);
        if (error) return json(400, { error });
        if (body?.section && body.rev !== undefined && body.rev !== draft.rev) {
          return json(409, { error: 'Draft changed.' });
        }
        return json(200, update(section, fields));
      }
      if (req.method === 'POST' && pathname === '/api/reset') return json(200, update(startPage()));
      if (req.method === 'POST' && pathname === '/api/proof') {
        const error = 'Check page needs Chrome to measure the page, and none was found.';
        if (!findChrome()) return json(503, { error });
        return json(200, await runProof(origin, draft));
      }
      return json(404, { error: 'Not found.' });
    } catch (error) {
      // The author reads `error`; whoever runs the server keeps the raw error in `detail` and in this log.
      console.error(error);
      return json(500, { error: serverErrorWords(error), detail: String(error?.message ?? error) });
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
