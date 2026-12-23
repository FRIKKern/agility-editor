import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { judge } from '../judge/judge.mjs';
import { incompleteMeasurementWords } from '../src/core/proof-issues.js';
import {
  injectBarkui, loadBarkuiAssets, MIME, PARTS, resolveAsset, stylesheets, withAssetBase,
} from './lib/barkui-serve.mjs';
import { chromeUp, findChrome, freePort, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { liveProofInput, readerProofNotes, renderLive } from './lib/dev-live-page.mjs';
import {
  DATASET, devDocument, DOC, QUERY_PATH, readDraftBody, readDraftJson, serverErrorWords, staleRev, writeRefusal,
} from './lib/draft.mjs';
import {
  FRAMES, largeTextFindings, LiveMeasurementError, measureCanvases, measureLarge, measureLive, withLargeText,
} from './lib/proof-canvas.mjs';
import { devSite, START_IMAGE, startImage, startPage } from './lib/dev-site.mjs';

export { stopOwnedChrome };

const ROOT = resolve(import.meta.dirname, '..');
const HTML = MIME['.html'];

export function judgeLivePage(snapshot, section) {
  return judge(liveProofInput(snapshot, section).input);
}

export async function prove(origin, { section, fields, rev, values }, frames = FRAMES, port = undefined) {
  const liveUrl = `${origin}/live`;
  const live = await fetch(liveUrl);
  if (!live.ok || live.headers.get('etag') !== `"${rev}"`) {
    throw new Error('Draft changed since the last check. Run Check page again.');
  }
  const ownChrome = port === undefined;
  if (ownChrome) {
    port = await freePort();
    if (await chromeUp(port)) throw new Error('Chrome port is in use.');
  }

  const dir = await mkdtemp(join(tmpdir(), 'agility-proof-'));
  let pid, result;
  try {
    if (ownChrome) pid = await startChrome(port);
    const file = join(dir, 'live.html');
    await writeFile(file, withAssetBase(await live.text(), origin));
    const snapshot = await measureLive(file, port, frames);
    const links = stylesheets(loadBarkuiAssets(ROOT, PARTS).baseCss);
    // The 200 % text pass runs in its own tab while the editor's canvases are measured.
    const [{ canvasFrames, dropped }, large] = await Promise.all([measureCanvases(origin, port,
      { section, fields, values }, { frames, liveBlocks: snapshot.blocks, dir, links }), measureLarge(file, port)]);
    const { input, findings } = liveProofInput({ ...snapshot, rev, canvas_frames: canvasFrames }, section);
    const largeFindings = largeTextFindings(large, section);
    const bundle = withLargeText(judge(input), largeFindings);
    const skipped = bundle.laws.some(({ id, status }) => id === 'skipped-heading-level' && status === 'fail');
    result = { bundle, liveUrl, findings: [...findings, ...dropped, ...largeFindings],
      ...readerProofNotes({ section, fields, values }, snapshot.blocks, skipped) };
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

<<<<<<< HEAD
/** Closes the server, and never waits for ever: a connection that asks for nothing, or is not answered, would keep it
 * waiting, and node:test puts no limit on a test's `after`, so the test would hang without its name.
 * @param {import('node:http').Server} server @param {number} waitMs @returns {Promise<void>} */
function closeServer(server, waitMs) {
  return new Promise((done, reject) => {
    const limit = setTimeout(() => server.getConnections((_, count) => {
      reject(new Error(`the dev server still had ${count} connection(s) open ${waitMs / 1000} s after it was told to `
        + 'close: whoever opened them must close them first'));
      server.closeAllConnections();
    }), waitMs);
    server.close((error) => { clearTimeout(limit); if (error) reject(error); else done(); });
=======
/** Gives a way to close the server that never waits for ever: node:test puts no limit on a test's `after`, so the test
 * would hang without its name. A connection that asks for nothing goes at once: a browser opens some beforehand, and
 * may be stopped after the server. One that asked goes with its answer, and is named when that takes too long.
 * @param {import('node:http').Server} server @returns {(waitMs: number) => Promise<void>} */
function closerOf(server) {
  /** @type {Set<import('node:net').Socket>} */ const sockets = new Set();
  /** @type {Set<import('node:http').IncomingMessage>} */ const asked = new Set();
  let closing = false;
  const dropQuiet = () => {
    const busy = new Set([...asked].map(({ socket }) => socket));
    for (const socket of sockets) if (!busy.has(socket)) socket.destroy();
  };
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.prependListener('request', (req, res) => {
    asked.add(req);
    res.on('close', () => {
      asked.delete(req);
      if (closing) dropQuiet();
    });
  });
  return (waitMs) => new Promise((done, reject) => {
    closing = true;
    const limit = setTimeout(() => {
      const what = [...asked].map(({ method, url }) => `${method} ${url}`).join(', ');
      reject(new Error(`the dev server had not answered ${what} ${waitMs / 1000} s after it was told to close`));
      server.closeAllConnections();
    }, waitMs);
    server.close((error) => { clearTimeout(limit); if (error) reject(error); else done(); });
    dropQuiet();
>>>>>>> 9bba9436
  });
}

/** To enable Core locally, set AGILITY_AGENT_NAME and AGILITY_AGENT_TOKEN before running npm run dev.
 * Use the printed origin as projectUrl, dataset "verification", and the same token. Read page drafts.m1-page
 * with perspective "raw", then pass its _rev to applyDocOp with a patch-block op.
 * @param {{ name: string, token: string }} [agent] */
export async function startDevServer(port = 4173, runProof = prove, readAsset = resolveAsset,
  agent = undefined) {
  const assets = loadBarkuiAssets(ROOT, PARTS);
  // Its own look comes with the page, so it is never first drawn without it.
  const index = injectBarkui(await readFile(join(ROOT, 'index.html'), 'utf8'),
    { ...assets, css: [...assets.css, '/src/chrome/writing-page.css'] });
  const liveLinks = stylesheets(assets.baseCss);
  const image = startImage();
  const page = devDocument(agent, startPage());
  const site = devSite(page, liveLinks);
  const server = createServer(async (req, res) => {
    const send = (status, body, type, headers = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
      res.end(body);
    };
    const json = (status, value, headers = {}) => send(status, JSON.stringify(value), MIME['.json'], headers);
    try {
      const { pathname, searchParams } = new URL(req.url, origin);
      // Another site's write, or a browser's not sent as JSON, is refused before the draft is read or changed.
      const refused = req.method !== 'GET' && req.method !== 'HEAD' && writeRefusal(req, origin);
      if (refused) return json(403, { error: refused });
      if ((req.method === 'GET' && pathname === DOC) || (req.method === 'POST' && pathname === `${DOC}/ops`))
        return await page.route(req, json);
      // GROQ on Barkpark's query URL: GET `?query=…&$id="m1-page"&perspective=drafts`, or POST `{ query, params }`.
      if (QUERY_PATH.exec(pathname)?.[1] === DATASET && (req.method === 'GET' || req.method === 'POST')) {
        const read = req.method === 'POST' ? await readDraftJson(req) : { body: undefined };
        if (read.error) return json(read.status, { error: read.error });
        return await page.query(searchParams, read.body, json);
      }
      if (pathname === START_IMAGE && (req.method === 'GET' || req.method === 'HEAD')) {
        return send(200, image.body, image.type, { 'x-content-type-options': 'nosniff' });
      }
      if (site.owns(req.method, pathname)) return await site.route(req, pathname, searchParams, send, json);
      if (req.method === 'GET') {
        if (pathname === '/' || pathname === '/index.html') return send(200, index, HTML);
        // The reader page is built as a site builds it: from the page PAGE_QUERY returns (docs/PAGE-SHAPE.md).
        if (pathname === '/live') {
          const reader = await page.reader();
          return send(200, renderLive(reader, searchParams.get('frame'), liveLinks),
            HTML, { etag: `"${reader.rev}"`, 'content-security-policy': "script-src 'none'" });
        }
        if (pathname === '/api/draft') return json(200, page.draft);
        if (agent && pathname === '/api/draft/events')
          return page.listen(res, req.headers['last-event-id'] ?? searchParams.get('after'));
        const asset = readAsset(assets, pathname);
        if (asset) return send(200, asset.body, asset.type);
      }
      if (req.method === 'PUT' && pathname === '/api/draft') {
        const parsed = await readDraftJson(req);
        if (parsed.error) {
          const headers = parsed.status === 413 && !req.complete ? { connection: 'close' } : undefined;
          return json(parsed.status, { error: parsed.error }, headers);
        }
        const { body } = parsed;
        const { draft } = page;
        const { error, section, fields, values } = readDraftBody(body, draft.fields, draft.section);
        if (error) return json(400, { error });
        if (body?.section && staleRev(body, draft.rev)) return json(409, { error: 'Draft changed.' });
        return json(200, page.update(section, fields, false, values ?? draft.values));
      }
      if (req.method === 'POST' && pathname === '/api/reset') {
        // `{ rev }`, the revision the tab last saw: a reset over a newer version is refused, as a save over it is.
        const { status, error, body } = await readDraftJson(req, true);
        if (error) return json(status, { error });
        if (staleRev(body, page.draft.rev)) return json(409, { error: 'Draft changed.' });
        return json(200, page.update(startPage()));
      }
      if (req.method === 'POST' && pathname === '/api/proof') {
        const error = 'Check page needs Chrome to measure the page, and none was found.';
        if (!findChrome()) return json(503, { error });
        return json(200, await runProof(origin, page.draft));
      }
      return json(404, { error: 'Not found.' });
    } catch (error) {
      // The author reads `error`; whoever runs the server keeps the raw error in `detail` and in this log.
      console.error(error);
      const words = error instanceof LiveMeasurementError
        ? incompleteMeasurementWords(error.reason) : serverErrorWords(error);
      return json(500, { error: words, detail: String(error?.message ?? error) });
    }
  });
  const closeServer = closerOf(server);
  const origin = `http://127.0.0.1:${await listen(server, port)}`;
<<<<<<< HEAD
  const close = ({ waitMs = 10_000 } = {}) => { page.close(); return closeServer(server, waitMs); };
=======
  const close = ({ waitMs = 10_000 } = {}) => { page.close(); return closeServer(waitMs); };
>>>>>>> 9bba9436
  return { url: `${origin}/`, close };
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2);
  const port = args.length ? Number(args[1]) : undefined;
  if (args.length && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]) || port > 65535)) {
    console.error('Usage: node scripts/dev.mjs [--port 4173]');
    process.exitCode = 1;
  } else {
    const { AGILITY_AGENT_NAME: name, AGILITY_AGENT_TOKEN: token } = process.env;
    const server = await startDevServer(port, prove, resolveAsset, name || token ? { name, token } : undefined);
    console.log(`Listening at ${server.url}`);
  }
}
