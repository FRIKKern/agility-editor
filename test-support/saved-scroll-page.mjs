// For a measurement, never merged. What measure-saved-scroll-round.mjs puts in the page and beside it: the answer to a
// save that waits until it is let go, a record of what scrolls the page, and a picture that waits, loads or fails.
import { startImage } from '../scripts/lib/start-page.mjs';

/** Runs in the page before its own scripts. Nothing outside this function is there.
 * @param {string} button @param {string} block */
export function record(button, block) {
  if (window !== window.top) return; // the email's own frame
  const page = /** @type {any} */ (window), ownFetch = window.fetch;
  /** @type {any[]} */ const log = [];
  /** @type {(() => void)[]} */ const waiting = [];
  Error.stackTraceLimit = 40;
  const now = () => Math.round(performance.now() * 10) / 10;
  const note = (/** @type {string} */ what, more = {}) => { log.push({ ms: now(), what, y: scrollY, ...more }); };
  const name = (/** @type {any} */ node) => !node ? 'nothing' : node === window ? 'the window'
    : [node.localName, node.dataset?.blockId ?? node.dataset?.slot, node.getAttribute?.('aria-label')]
      .filter(Boolean).join(' ');
  const box = (/** @type {Element | null} */ node) => {
    const r = node?.getBoundingClientRect();
    return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null;
  };

  const saves = page.savedScroll = {
    log, note, hold: false, sent: 0,
    /** How many answers have come and wait here. */
    get held() { return waiting.length; },
    release() {
      saves.hold = false;
      for (const go of waiting.splice(0)) go();
    },
    /** Where everything is now, and what is at the button's centre. */
    look() {
      const el = document.querySelector(button), r = el?.getBoundingClientRect();
      const hit = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { ms: now(), y: scrollY, window: innerHeight, page: document.documentElement.scrollHeight,
        block: box(document.querySelector(block)), button: box(el),
        centre: !el ? 'no button' : !hit ? 'nothing' : el.contains(hit) ? 'button' : name(hit),
        focus: name(document.activeElement) };
    },
  };
  page.fetch = async (/** @type {any} */ path, /** @type {any} */ init) => {
    if (init?.method !== 'PUT' || !String(path).includes('/api/draft')) return ownFetch(path, init);
    saves.sent++;
    note('save sent');
    const answer = await ownFetch(path, init);
    note('answer came', { status: answer.status });
    if (saves.hold) await new Promise((done) => { waiting.push(() => done(undefined)); });
    note('answer given');
    return answer;
  };

  // Every call that moved the page, and who made it.
  const callers = () => (new Error().stack ?? '').split('\n').map((line) =>
    line.match(/at (?:async )?(?:(.+?) \()?https?:\/\/[^/]+\/(src\/[^):?]+)[^:]*:(\d+)/))
    .filter(Boolean).map((found) => `${found?.[1] ?? 'a function'} ${found?.[2]}:${found?.[3]}`);
  const watch = (/** @type {any} */ owner, /** @type {string} */ call) => {
    const own = owner[call];
    owner[call] = function (/** @type {any[]} */ ...args) {
      const from = scrollY, out = own.apply(this, args);
      if (scrollY !== from) note('moved', { call, from, on: name(this ?? window), callers: callers() });
      return out;
    };
  };
  for (const call of ['scrollTo', 'scrollBy', 'scroll']) for (const owner of [window, Element.prototype]) {
    watch(owner, call);
  }
  watch(Element.prototype, 'scrollIntoView');
  watch(HTMLElement.prototype, 'focus');
  // What no call above explains is the browser's own.
  addEventListener('scroll', () => note('page scrolled'), { passive: true });
  for (const type of ['load', 'error']) addEventListener(type, ({ target }) => {
    if (target instanceof HTMLImageElement && target.src.includes('market.example')) note(`picture ${type}`);
  }, true);
}

/** A DevTools line of its own to the page at `url`, for the picture's requests alone.
 * `waits`: they wait until `fail` is called, and then fail as an address that isn't there. `loads`: they get a picture.
 * @param {number} port @param {string} url @param {'waits' | 'loads'} how */
export async function pictureGate(port, url, how) {
  const all = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = all.find((/** @type {any} */ one) => one.type === 'page' && one.url.startsWith(url));
  if (!target) throw new Error('the page is not in the list of pages');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, failed) => {
    ws.onopen = () => done(undefined);
    ws.onerror = () => failed(new Error('no second line to the page'));
  });
  let id = 0, open = false;
  /** @type {string[]} */ const held = [];
  const send = (/** @type {string} */ method, /** @type {object} */ params) =>
    ws.send(JSON.stringify({ id: ++id, method, params }));
  const refuse = (/** @type {string} */ requestId) =>
    send('Fetch.failRequest', { requestId, errorReason: 'NameNotResolved' });
  const { body, type } = startImage();
  const ready = new Promise((done, failed) => {
    ws.onmessage = ({ data }) => {
      const told = JSON.parse(String(data));
      if (told.id === 1) return told.error ? failed(new Error(told.error.message)) : done(undefined);
      if (told.method !== 'Fetch.requestPaused') return;
      const { requestId } = told.params;
      if (how === 'loads') {
        send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: body.toString('base64'),
          responseHeaders: [{ name: 'content-type', value: type },
            { name: 'access-control-allow-origin', value: '*' }] });
      } else if (open) refuse(requestId);
      else held.push(requestId);
    };
  });
  send('Fetch.enable', { patterns: [{ urlPattern: 'https://market.example/*' }] });
  await ready;
  return {
    get held() { return held.length; },
    fail() {
      open = true;
      for (const requestId of held.splice(0)) refuse(requestId);
    },
    close() { ws.close(); },
  };
}
