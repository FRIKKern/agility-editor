// Headless Chrome test harness for <bp-agility>: loads chrome strictly through @barkpark/barkui's own tokens,
// base CSS and parts/<name>/{part.css,part.json} manifests (seam 5), and drives one tab via CDP WebSocket.

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertBrowserAllowed } from '../../scripts/lib/no-browser.mjs';
import { ciFont, reach } from '../../test-support/chrome-env.mjs';

export { freePort } from '../../test-support/chrome-env.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const BARKUI = join(ROOT, 'node_modules/@barkpark/barkui');
const BARKUI_PARTS = ['button', 'segmented-control', 'toolbar'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function findPkgRoot(filePath) {
  let dir = dirname(filePath);
  while (dir !== dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`no package.json above ${filePath}`);
}

/** Reads @barkpark/barkui's part.json manifests and builds a browser import map + stylesheet list from them. */
function loadBarkuiManifest(parts = BARKUI_PARTS) {
  const req = createRequire(join(BARKUI, 'package.json'));
  /** @type {Set<string>} */ const specs = new Set();
  for (const part of parts) {
    const manifest = JSON.parse(readFileSync(join(BARKUI, 'parts', part, 'part.json'), 'utf8'));
    for (const spec of manifest.imports ?? []) specs.add(spec);
  }
  /** @type {Map<string, string>} */ const roots = new Map();
  /** @type {Record<string, string>} */ const imports = {};
  /** @type {string[]} */ const baseCss = [];
  const registerPkg = (dir) => {
    if (roots.has(dir)) return;
    const mount = `/barkui/pkg/${roots.size}`;
    roots.set(dir, mount);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const pick = (t) => (typeof t === 'string' ? t : t && typeof t === 'object' ? pick(t.default) : null);
    for (const [sub, target] of Object.entries(pkg.exports ?? {})) {
      const rel = pick(target);
      if (!rel) continue;
      const url = `${mount}/${rel.replace(/^\.\//, '')}`;
      if (sub === './web.css') { baseCss.push(url); continue; }
      if (!rel.endsWith('.js')) continue;
      imports[sub === '.' ? pkg.name : `${pkg.name}/${sub.slice(2)}`] = url;
    }
    for (const [sub, target] of Object.entries(pkg.imports ?? {})) {
      const rel = pick(target);
      if (rel && rel.endsWith('.js')) imports[sub] = `${mount}/${rel.replace(/^\.\//, '')}`;
    }
    const localReq = createRequire(join(dir, 'package.json'));
    for (const peer of Object.keys(pkg.peerDependencies ?? {})) {
      registerPkg(dirname(localReq.resolve(`${peer}/package.json`)));
    }
  };
  for (const spec of specs) registerPkg(findPkgRoot(req.resolve(spec)));
  const css = [...baseCss, '/barkui/tokens.css', '/barkui/css/base.css',
    ...parts.map((p) => `/barkui/parts/${p}/part.css`), '/src/chrome/layout.css'];
  const boot = [...specs].map((s) => `import ${JSON.stringify(s)};`).join('\n');
  const html = [
    '<!doctype html><meta charset="utf-8">',
    ...css.map((href) => `<link rel="stylesheet" href="${href}">`),
    `<script type="importmap">${JSON.stringify({ imports })}</script>`,
    '<script type="module" src="/barkui/boot.js"></script>',
    '<script type="module" src="/src/element/bp-agility.js"></script>',
    '<main id="mount"></main>',
  ].join('\n');
  return { html, boot, pkgDirs: [...roots.entries()] };
}

function safeFile(base, rel) {
  const target = resolve(base, '.' + rel);
  if (!target.startsWith(base + '/') && target !== base) return null;
  return existsSync(target) ? target : null;
}

/** Starts a loopback HTTP server serving the editor page, src/, and @barkpark/barkui assets. */
export async function startServer() {
  const { html, boot, pkgDirs } = loadBarkuiManifest();
  const server = createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/' || pathname === '/index.html') {
      res.writeHead(200, { 'content-type': MIME['.html'] });
      res.end(html);
      return;
    }
    if (pathname === '/barkui/boot.js') {
      res.writeHead(200, { 'content-type': MIME['.js'] });
      res.end(boot);
      return;
    }
    let file = null;
    if (pathname.startsWith('/src/')) file = safeFile(join(ROOT, 'src'), pathname.slice(4));
    else if (pathname.startsWith('/barkui/pkg/')) {
      for (const [dir, mount] of pkgDirs) {
        if (pathname.startsWith(`${mount}/`)) { file = safeFile(dir, pathname.slice(mount.length)); break; }
      }
    } else if (pathname.startsWith('/barkui/')) file = safeFile(BARKUI, pathname.slice(7));
    if (!file) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { url: `http://127.0.0.1:${addr.port}/`, close: () => new Promise((r) => server.close(() => r(undefined))) };
}

/** Opens one tab on headless Chrome over CDP WebSocket with helpers for eval, real clicks and keys. A new tab on a
 * Chrome already on the port is a browser window too, so a machine marked no-browser refuses first. */
export async function openTab(/** @type {number} */ port, { timeoutMs = 30000 } = {}) {
  assertBrowserAllowed();
  const base = `http://127.0.0.1:${port}`;
  const target = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = () => res(undefined);
    ws.onerror = () => rej(new Error(`no DevTools socket on ${port}`));
  });
  let seq = 0;
  /** @type {Error | null} */ let lost = null;
  // A test that goes elsewhere leaves, also when the page asks first because something is unsaved. A "Leave page?" the
  // test didn't cause by its own navigation stays open.
  let leaving = false;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.method === 'Page.frameNavigated' && !msg.params.frame.parentId) leaving = false;
    if (leaving && msg.method === 'Page.javascriptDialogOpening' && msg.params.type === 'beforeunload') {
      ws.send(JSON.stringify({ id: ++seq, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
    }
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
  const send = (/** @type {string} */ method, /** @type {any} */ params = {}) => new Promise((res, rej) => {
    if (lost) return rej(lost);
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      // Which of many calls hung: the beginning of what the page was asked.
      const asked = params.expression?.replace(/\s+/g, ' ').trim().slice(0, 160);
      rej(new Error(`${method} timed out${asked ? `: ${asked}` : ''}`));
    }, timeoutMs);
    pending.set(id, { res, rej, timer, method });
    if (method === 'Page.navigate' || method === 'Page.reload') leaving = true;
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
    await reach(evaluate, selector);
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
  /** Escape, if a text is open on the canvas: its block is chosen then. */
  const closeText = async () => {
    if (await evaluate(`Boolean(document.querySelector('[data-slot=agility-text]'))`)) await key('Escape');
  };
  /** Chooses a block. A click in words opens them for writing, so a test that wants to know what a click does uses
   * `click`. @param {string} selector */
  const chooseBlock = async (selector) => { await click(selector); await closeText(); };
  // modifiers is CDP's bit mask: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift.
  const key = async (/** @type {string} */ k, code = k, modifiers = 0) => {
    const text = k === ' ' && !modifiers ? ' ' : undefined;
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, modifiers, ...(text && { text }) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers });
    if (k.startsWith('Arrow') && (modifiers & 1)) {
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', modifiers: modifiers & ~1 });
    }
  };
  const close = async () => { ws.close(); await fetch(`${base}/json/close/${target.id}`).catch(() => {}); };
  await send('Page.enable');
  await ciFont(send);
  return { send, evaluate, click, chooseBlock, closeText, key, close };
}
