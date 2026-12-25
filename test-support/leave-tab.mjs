// Agility's own page in a real browser, asked to leave: whether the browser puts "Leave page?" to the author. It only
// does so on a page the author has touched, so the page is clicked once first. The answer is always to stay.
import assert from 'node:assert/strict';
import { keyboard, PAINT } from '../scripts/lib/keyboard-journey.mjs';
import { openConflictTab } from './conflict-tab.mjs';
import { NO_TRIES } from './own-tries.mjs';

// Each PUT of the draft waits while `gate` is set. What the gate opens with is the answer: a status, 0 for a lost
// connection, or 200 to let the save go on to the server.
const GATE = `(() => {
  const send = window.fetch;
  window.fetch = async (url, init) => {
    if (!window.gate || init?.method !== 'PUT') return send(url, init);
    window.held = true;
    const status = await window.gate;
    if (!status) throw new TypeError('Failed to fetch');
    return status === 200 ? send(url, init) : Response.json({ error: 'No.' }, { status });
  };
})()`;

/** @param {import('node:test').TestContext} t */
export async function openLeaveTab(t) {
  const tab = await openConflictTab(t, 1440, 'light', 16);
  const { port, url, send, evaluate, wait } = tab;
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const events = new WebSocket(list.find((page) => page.url === url).webSocketDebuggerUrl);
  await new Promise((open, fail) => { events.onopen = open; events.onerror = fail; });
  t.after(() => events.close());
  let id = 0;
  const tell = (/** @type {string} */ method, params = {}) =>
    events.send(JSON.stringify({ id: ++id, method, params }));
  tell('Page.enable');

  /** Tries to leave. True when the author was asked, and stayed; false when the page was left without a word.
   * @param {'reload' | 'close' | 'away'} how */
  const leave = async (how) => {
    const asked = await attempt(how);
    // The page is itself again once it draws: Chrome drops a close that comes before the last answer is settled.
    if (asked) await evaluate(PAINT);
    return asked;
  };
  const attempt = (/** @type {'reload' | 'close' | 'away'} */ how) => new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error(`${how}: neither asked nor left`)), 15000);
    const again = how === 'close' ? setInterval(() => tell('Page.close'), 4000) : undefined;
    const settle = (/** @type {boolean} */ asked) => {
      clearTimeout(late);
      clearInterval(again);
      events.onmessage = events.onclose = null;
      done(asked);
    };
    events.onclose = () => settle(false);
    events.onmessage = ({ data }) => {
      const { method, params } = JSON.parse(String(data));
      if (method === 'Page.javascriptDialogClosed') return settle(true);
      if (method === 'Page.frameNavigated' && !params.frame.parentId) return settle(false);
      if (method !== 'Page.javascriptDialogOpening') return;
      clearInterval(again);
      assert.equal(params.type, 'beforeunload');
      tell('Page.handleJavaScriptDialog', { accept: false });
    };
    if (how === 'close') tell('Page.close');
    else if (how === 'reload') tell('Page.reload');
    else tell('Page.navigate', { url: new URL('/live', url).href });
  });

  /** Waits for the page to be ready and touches it, as an author does before writing. */
  const ready = async () => {
    await wait(`document.readyState === 'complete' && window.editor?.readOnly === false`);
    await evaluate(GATE);
    await evaluate(NO_TRIES); // After a save that failed, only the author's own way out counts here.
    const at = { x: 3, y: 3, button: 'left', clickCount: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
    assert.equal(await evaluate('navigator.userActivation.hasBeenActive'), true);
  };
  await ready();
  return {
    ...tab, ...keyboard(send), leave, ready,
    /** Holds the next saves back, until `answer`. */
    hold: () => evaluate('window.gate = new Promise((done) => { window.release = done; }); window.held = false; true'),
    answer: (/** @type {number} */ status) => evaluate(`window.release(${status}); window.gate = null; true`),
    heading: () => evaluate(`editor.section.blocks.find((block) => block.id === 'h1').heading`),
  };
}
