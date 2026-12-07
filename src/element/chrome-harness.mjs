// Headless Chrome test harness for <bp-agility>: serves src/, BarkUI CSS and BarkUI's web bundle over loopback
// HTTP and drives one Chrome tab via CDP WebSocket with real pointer and keyboard input.

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const BARKUI = join(ROOT, 'node_modules/@barkpark/barkui');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function resolveWebBrowserDir() {
  const pkg = JSON.parse(readFileSync(join(BARKUI, 'package.json'), 'utf8'));
  const webPkg = Object.keys(pkg.dependencies ?? {}).find((k) => k.endsWith('/web'));
  if (!webPkg) throw new Error('BarkUI package.json does not declare a /web dependency');
  const req = createRequire(join(BARKUI, 'package.json'));
  return join(dirname(req.resolve(`${webPkg}/package.json`)), 'browser');
}

const PAGE = [
  '<!doctype html><meta charset="utf-8">',
  '<link rel="stylesheet" href="/web/web.css">',
  '<link rel="stylesheet" href="/barkui/tokens.css">',
  '<link rel="stylesheet" href="/barkui/css/base.css">',
  '<link rel="stylesheet" href="/barkui/parts/button/part.css">',
  '<link rel="stylesheet" href="/barkui/parts/segmented-control/part.css">',
  '<link rel="stylesheet" href="/barkui/parts/toolbar/part.css">',
  '<link rel="stylesheet" href="/src/chrome/layout.css">',
  '<script type="module" src="/web/web/button.js"></script>',
  '<script type="module" src="/web/web/segmented-control.js"></script>',
  '<script type="module" src="/web/web/toolbar.js"></script>',
  '<script type="module" src="/src/element/bp-agility.js"></script>',
  '<main id="mount"></main>',
].join('\n');

function safeFile(base, rel) {
  const target = resolve(base, '.' + rel);
  if (!target.startsWith(base + '/') && target !== base) return null;
  return existsSync(target) ? target : null;
}

/** Starts a local HTTP server serving the editor page, src/, BarkUI CSS and BarkUI's web bundle. */
export async function startServer() {
  const webDir = resolveWebBrowserDir();
  const server = createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/' || pathname === '/index.html') {
      res.writeHead(200, { 'content-type': MIME['.html'] });
      res.end(PAGE);
      return;
    }
    let file = null;
    if (pathname.startsWith('/src/')) file = safeFile(join(ROOT, 'src'), pathname.slice(4));
    else if (pathname.startsWith('/barkui/')) file = safeFile(BARKUI, pathname.slice(7));
    else if (pathname.startsWith('/web/')) file = safeFile(webDir, pathname.slice(4));
    if (!file) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${addr.port}/`,
    close: () => new Promise((r) => server.close(() => r(undefined))),
  };
}

/** Opens one tab on headless Chrome over CDP WebSocket with helpers for eval, real clicks and keys. */
export async function openTab(/** @type {number} */ port, { timeoutMs = 30000 } = {}) {
  const base = `http://127.0.0.1:${port}`;
  const target = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = () => res(undefined);
    ws.onerror = () => rej(new Error(`no DevTools socket on ${port}`));
  });
  let seq = 0;
  /** @type {Error | null} */ let lost = null;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    const p = msg.id && pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.rej(new Error(`${p.method}: ${msg.error.message}`));
    else p.res(msg.result);
  };
  ws.onclose = () => {
    lost = new Error(`DevTools socket on ${port} closed`);
    for (const p of pending.values()) { clearTimeout(p.timer); p.rej(lost); }
    pending.clear();
  };
  const send = (/** @type {string} */ method, params = {}) => new Promise((res, rej) => {
    if (lost) return rej(lost);
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`${method} timed out`)); }, timeoutMs);
    pending.set(id, { res, rej, timer, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (/** @type {string} */ expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error(`page threw: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    }
    return r.result.value;
  };
  const click = async (/** @type {string} */ selector) => {
    const box = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('missing element: ' + ${JSON.stringify(selector)});
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    if (box.w <= 0 || box.h <= 0) throw new Error(`zero-size element for click: ${selector}`);
    const opts = { x: box.x, y: box.y, button: 'left', clickCount: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...opts });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...opts });
  };
  const key = async (/** @type {string} */ k, code = k) => {
    const text = k === ' ' ? ' ' : undefined;
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, ...(text && { text }) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code });
  };
  const close = async () => { ws.close(); await fetch(`${base}/json/close/${target.id}`).catch(() => {}); };
  return { send, evaluate, click, key, close };
}
