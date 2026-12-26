// One browser tab for the author trial: DevTools commands plus the events an author would notice (question boxes,
// file choosers, page errors, refused requests). It knows nothing about the editor.
import { assertBrowserAllowed } from '../lib/no-browser.mjs';

/** @param {number} port @param {(line: string) => void} log */
export async function openTab(port, log) {
  assertBrowserAllowed();
  const base = `http://127.0.0.1:${port}`;
  const target = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('no DevTools socket')); });
  let seq = 0;
  const waiting = new Map();
  const state = { leave: true, files: null, said: [], fail: [] };

  /** @type {(method: string, params?: object) => Promise<any>} */
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); fail(new Error(`${method}: no answer in 30 s`)); }, 30000);
    waiting.set(id, { done, fail, timer, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const on = {
    'Page.javascriptDialogOpening': (e) => {
      log(`QUESTION BOX (${e.type}): "${e.message}" -> ${state.leave ? 'OK' : 'Cancel'}`);
      state.said.push(e.message || e.type);
      send('Page.handleJavaScriptDialog', { accept: state.leave }).catch(() => {});
    },
    // Only when a story asks for it: a save that never arrives, or one the server answers with an error.
    'Fetch.requestPaused': ({ requestId, request }) => {
      const how = request.method === 'PUT' ? state.fail.shift() : undefined;
      if (how) log(`THE SAVE IS MADE TO FAIL: ${how}`);
      if (how === 'lost') send('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' });
      else if (how) send('Fetch.fulfillRequest', { requestId, responseCode: 500,
        responseHeaders: [{ name: 'content-type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify({ error: 'Something went wrong.' })).toString('base64') });
      else send('Fetch.continueRequest', { requestId });
    },
    'Page.screencastFrame': (e) => {
      state.frame?.(e);
      send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
    },
    'Page.fileChooserOpened': (e) => {
      log(`FILE CHOOSER opened (${e.mode}); chosen: ${state.files ?? 'nothing'}`);
      if (state.files) send('DOM.setFileInputFiles', { files: state.files, backendNodeId: e.backendNodeId });
      state.files = null;
    },
    'Runtime.exceptionThrown': (e) => log(`PAGE ERROR: ${e.exceptionDetails.exception?.description
      ?? e.exceptionDetails.text}`),
    'Network.responseReceived': (e) => {
      if (e.response.status >= 400) log(`REFUSED ${e.response.status} ${new URL(e.response.url).pathname}`);
    },
  };
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (!msg.id) return on[msg.method]?.(msg.params);
    const w = waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    clearTimeout(w.timer);
    if (msg.error) w.fail(new Error(`${w.method}: ${msg.error.message}`)); else w.done(msg.result);
  };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true,
      userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  for (const domain of ['Page', 'Runtime', 'Network', 'DOM']) await send(`${domain}.enable`);
  await send('Page.setInterceptFileChooserDialog', { enabled: true });
  const close = async () => { ws.close(); await fetch(`${base}/json/close/${target.id}`).catch(() => {}); };
  return { send, evaluate, close, state, id: target.id };
}
