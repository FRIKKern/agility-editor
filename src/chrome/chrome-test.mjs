// Headless Chrome fixture that loads the browser parts and styles declared by the pinned BarkUI package.
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { chromeUp, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort } from '../../test-support/chrome-env.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const BARKUI = '/node_modules/@barkpark/barkui';
const requirePart = createRequire(`${ROOT}${BARKUI}/package.json`);

function markup(parts) {
  const modules = new Set();
  const styles = new Set([`${BARKUI}/tokens.css`, `${BARKUI}/css/base.css`, '/src/chrome/layout.css']);
  for (const part of parts) {
    const manifest = JSON.parse(readFileSync(`${ROOT}${BARKUI}/parts/${part}/part.json`, 'utf8'));
    styles.add(`${BARKUI}/parts/${part}/part.css`);
    for (const spec of manifest.imports) {
      const owner = spec.slice(0, spec.lastIndexOf('/'));
      const name = spec.slice(spec.lastIndexOf('/') + 1);
      const pkg = dirname(requirePart.resolve(`${owner}/package.json`)).slice(ROOT.length);
      modules.add(`${pkg}/browser/web/${name}.js`);
      styles.add(`${pkg}/browser/web.css`);
    }
  }
  return [
    '<!doctype html><meta charset="utf-8">',
    ...[...styles].map((href) => `<link rel="stylesheet" href="${href}">`),
    ...[...modules].map((src) => `<script type="module" src="${src}"></script>`),
    '<main></main>',
  ].join('\n');
}

/** @param {import('node:test').TestContext} t @param {string[]} parts @param {number} [height] */
export async function openChrome(t, parts, height) {
  const html = markup(parts);
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(html);
    }
    const path = new URL(req.url, 'http://localhost').pathname;
    const dirs = '(?:chrome|core|history|ops|model|canvas|geometry|element)';
    const asset = new RegExp(`^(?:/node_modules/|/src/${dirs}/)[\\w@./-]+\\.(js|css)$`).exec(path);
    if (asset) {
      try {
        const body = readFileSync(ROOT + path);
        res.setHeader('content-type', asset[1] === 'js' ? 'text/javascript' : 'text/css');
        return res.end(body);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    res.writeHead(404).end();
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());

  const port = await freePort();
  if (await chromeUp(port)) throw new Error(`Chrome port ${port} is already in use`);
  const pid = await startChrome(port, { waitMs: 25000 });
  t.after(() => stopOwnedChrome(port, pid));
  const signal = AbortSignal.any([t.signal, AbortSignal.timeout(10000)]);
  const [target] = await fetch(`http://127.0.0.1:${port}/json/list`, { signal }).then((response) => response.json())
    .catch((error) => {
      throw new Error(`Cannot list Chrome DevTools targets: ${error.message}`, { cause: error });
    });
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  t.after(() => ws.close());
  await once(ws, 'open', { signal }).catch((error) => {
    throw new Error(`Cannot connect to Chrome DevTools: ${error.message}`, { cause: error });
  });

  let sequence = 0;
  /** @typedef {{ method: string, params: any, sessionId?: string }} DevToolsEvent */
  /** @type {Set<(message: DevToolsEvent) => void>} */ const listeners = new Set();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method) for (const listener of listeners) listener(message);
  });
  /** Hears every DevTools event, from the page and from any session it attached; returns a stop function.
   * @param {(message: DevToolsEvent) => void} listener */
  const listen = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  /** @param {string} method @param {Record<string, unknown>} [params] @param {string} [sessionId] */
  function send(method, params = {}, sessionId) {
    const id = ++sequence;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        ws.removeEventListener('message', receive);
        fail(new Error(`${method} timed out`));
      }, 10000);
      function receive(event) {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        ws.removeEventListener('message', receive);
        clearTimeout(timer);
        if (message.error) fail(new Error(message.error.message));
        else done(message.result);
      }
      ws.addEventListener('message', receive);
      ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
    });
  }

  /** @param {string} expression */
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  /** @param {string} selector @param {{ checkHit?: boolean }} [options] */
  async function click(selector, { checkHit = false } = {}) {
    // After a scroll, wait two frames: until one is drawn, Chrome routes input by the old layout, so a click can land
    // in an out-of-process frame (such as the Email preview's sandboxed frame) that used to be there.
    const [x, y] = await evaluate(`(async () => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing element');
      el.scrollIntoView({ block: 'nearest' });
      for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
      const { x, y, width, height } = el.getBoundingClientRect();
      if (!width || !height) throw new Error('Hidden element');
      const center = [x + width / 2, y + height / 2];
      if (${checkHit}) {
        const hit = document.elementFromPoint(...center);
        if (!el.contains(hit)) throw new Error('Click center hits ' + (hit?.localName ?? 'nothing'));
      }
      return center;
    })()`);
    if (checkHit) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  await send('Page.enable');
  if (height) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height, deviceScaleFactor: 1, mobile: false });
  }
  await send('Page.navigate', { url: `http://127.0.0.1:${address.port}/` });
  await evaluate(`(async () => {
    if (document.readyState === 'loading') {
      await new Promise((done) => document.addEventListener('DOMContentLoaded', done, { once: true }));
    }
  })()`);
  return { evaluate, click, send, listen };
}
