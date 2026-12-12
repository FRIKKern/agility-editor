// One page in a headless Chrome, driven over the DevTools protocol on its WebSocket. openPage(port) opens a fresh
// tab; send(method, params) answers with the command's result or throws its error; evaluate(expression) returns the
// expression's value (promises awaited); close() closes the tab. Every command is bounded by timeoutMs, and a closed
// socket fails every command still waiting. A new tab on a Chrome already on the port is a browser window too, so a
// machine marked no-browser refuses before anything is fetched (scripts/lib/no-browser.mjs).
import { assertBrowserAllowed } from '../../scripts/lib/no-browser.mjs';

export async function openPage(port, { timeoutMs = 30000 } = {}) {
  assertBrowserAllowed();
  const base = `http://127.0.0.1:${port}`;
  const target = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error(`no DevTools socket on ${port}`));
  });
  let seq = 0, lost = null;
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
    lost = new Error(`the DevTools socket on ${port} closed`);
    for (const p of pending.values()) { clearTimeout(p.timer); p.rej(lost); }
    pending.clear();
  };
  /** @type {(method: string, params?: object) => Promise<any>} */
  const send = (method, params = {}) => new Promise((res, rej) => {
    if (lost) return rej(lost);
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      rej(new Error(`${method} had no answer in ${timeoutMs / 1000} s`));
    }, timeoutMs);
    pending.set(id, { res, rej, timer, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error(`the page threw: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    }
    return r.result.value;
  };
  const close = async () => {
    ws.close();
    await fetch(`${base}/json/close/${target.id}`).catch(() => {});
  };
  return { send, evaluate, close };
}
