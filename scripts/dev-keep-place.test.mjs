// After a reload the author is where they were, in a long article in headless Chrome at 1440 and 390 px: with pictures
// of unknown size above, with a server slow to answer, and never against the author's own scroll or an address with a
// # in it. With AGILITY_EVIDENCE_DIR set it saves keep-place-<when>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const HERE = 'p6-2';

/** The article with a picture of its own size, not said in the page, in parts one to three. */
function withPictures() {
  const section = longArticle(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  for (const part of [1, 2, 3]) {
    const at = section.blocks.findIndex(({ id }) => id === `p${part}-2`) + 1;
    section.blocks.splice(at, 0, /** @type {any} */ ({ id: `img${part}`, type: 'figure', alt: 'A shape.',
      src: `${START_IMAGE}?${part}` }));
  }
  section.blocks.forEach(({ id }, i) => {
    wide.places[id] = { area: [i + 1, 5, i + 2, 21] };
    compact.places[id] = { area: [i + 1, 1, i + 2, 9] };
  });
  return section;
}

/** Where the page and the block stand, and whether every picture is there. */
const PLACE = `(() => { const block = document.querySelector('[data-block-id="${HERE}"]');
  const images = [...document.querySelectorAll('[data-slot=agility-canvas] img')];
  return { y: Math.round(scrollY), block: block && Math.round(block.getBoundingClientRect().top),
    images: images.filter(({ complete, naturalWidth }) => complete && naturalWidth).length }; })()`;

/** Between the browser and the server: pictures and the page itself arrive as late as `late` says, in ms.
 * @param {import('node:test').TestContext} t @param {string} to @param {{ picture: number, page: number }} late */
async function slowly(t, to, late) {
  const { hostname, port } = new URL(to);
  const between = createServer(async (req, res) => {
    const picture = req.url?.startsWith('/media/');
    if (req.method === 'GET') await pause(picture ? late.picture : req.url === '/api/draft' ? late.page : 0);
    const ask = request({ hostname, port, path: req.url, method: req.method,
      headers: { ...req.headers, host: `${hostname}:${port}` } }, (answer) => {
      res.writeHead(answer.statusCode ?? 500, { ...answer.headers, ...(picture && { 'cache-control': 'no-store' }) });
      answer.pipe(res);
    });
    ask.on('error', () => res.destroy());
    req.pipe(ask);
  });
  await new Promise((done) => between.listen(0, '127.0.0.1', () => done(null)));
  t.after(() => { between.closeAllConnections(); between.close(); });
  return `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (between.address()).port}/`;
}

/** @param {import('node:test').TestContext} t @param {Look} look */
async function reader(t, look) {
  const tab = await devLooks(t), { evaluate, send, still, wait } = tab, late = { picture: 0, page: 0 };
  await tab.open(look, withPictures());
  const url = await slowly(t, tab.server.url, late);
  await send('Page.navigate', { url });
  await wait(`location.href === '${url}' && ${EDITOR}?.readOnly === false && ${PLACE}.images === 3`);
  await still();
  await evaluate(`scrollBy({ top: document.querySelector('[data-block-id="${HERE}"]').getBoundingClientRect().top - 120,
    behavior: 'instant' })`);
  await still();
  const reload = async () => {
    await evaluate('window.__before = true');
    await send('Page.reload');
    await wait('!window.__before && document.readyState !== "loading"');
  };
  const ready = async () => {
    await wait(`${EDITOR}?.readOnly === false && ${PLACE}.images === 3`, 30000);
    await pause(400);
    await still();
    return evaluate(PLACE);
  };
  return { ...tab, url, late, reload, ready };
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  for (const [when, delay] of /** @type {const} */ ([['at once', {}], ['slow pictures', { picture: 900 }],
    ['a slow start', { page: 3000, picture: 300 }]])) {
    test(`at ${lookName(look)} a reload keeps the place: ${when}`, { skip, timeout: 120000 }, async (t) => {
      const me = await reader(t, look), before = await me.evaluate(PLACE);
      await me.shot(`keep-place-before`);
      Object.assign(me.late, delay);
      for (const turn of [1, 2]) {
        await me.reload();
        const after = await me.ready();
        console.log(`PLACE ${lookName(look)} ${when} ${turn}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
        ok(Math.abs(after.block - before.block) <= 2, `${turn}: ${before.block} before, ${after.block} after`);
      }
      deepEqual(await me.evaluate(`[${EDITOR}.style.minHeight, ${EDITOR}.style.minBlockSize,
        document.documentElement.style.length]`), ['', '', 0], 'nothing is left behind');
      await me.shot(`keep-place-${when.replaceAll(' ', '-')}`);
    });
  }

  test(`at ${lookName(look)} a reload never moves an author who has scrolled`, { skip, timeout: 120000 }, async (t) => {
    const me = await reader(t, look), { evaluate, send } = me, { y } = await evaluate(PLACE);
    Object.assign(me.late, { page: 1500, picture: 900 });
    await me.reload();
    // The browser has put the author back, on a canvas not drawn yet.
    await me.wait(`Math.round(scrollY) === ${y}`);
    equal(await evaluate("!!document.querySelector('[data-slot=agility-block]')"), false);
    const wheel = (/** @type {number} */ deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200,
      y: 300, deltaX: 0, deltaY });
    await wheel(-20000);
    await me.wait('scrollY === 0');
    equal((await me.ready()).y, 0, 'the top, where the author went');
    // Down again while the pictures are on their way: what the author looks at stays put.
    await me.reload();
    await me.wait(`${EDITOR}?.readOnly === false`);
    await wheel(-300);
    await me.still();
    await me.still();
    const at = `(() => { const el = [...document.querySelectorAll('[data-slot=agility-block]')]
      .find((node) => node.getBoundingClientRect().top >= 0); return [el.dataset.blockId,
      Math.round(el.getBoundingClientRect().top)]; })()`;
    const looks = await evaluate(at);
    await me.ready();
    equal(await evaluate(`Math.round(document.querySelector('[data-block-id="${looks[0]}"]')
      .getBoundingClientRect().top)`), looks[1]);
  });
}

test('an address with a # finds its own place, and a new visit opens at the top', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await reader(t, [1440, 'wide', 'light', 16]), { evaluate, send } = me;
  me.late.page = 1000;
  const held = `[${EDITOR}.style.minBlockSize, scrollY]`;
  for (const path of ['/#proof-status', '/']) {
    await send('Page.navigate', { url: 'about:blank' });
    await me.wait("location.href === 'about:blank'");
    await send('Page.navigate', { url: new URL(path, me.url).href });
    await me.wait(`!!${EDITOR} && document.readyState !== 'loading'`);
    if (path === '/') deepEqual(await evaluate(held), ['', 0]);
    else {
      await me.ready();
      await me.reload();
      equal((await evaluate(held))[0], '');
    }
  }
});
