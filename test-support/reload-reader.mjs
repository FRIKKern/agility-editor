// A reader far down a long article with pictures, and a server that answers when it is told to, for the tests of what a
// reload keeps (scripts/dev-keep-place*.test.mjs).
import { createServer, request } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { START_IMAGE } from '../scripts/lib/start-page.mjs';
import { devLooks, EDITOR } from './dev-looks.mjs';
import { longArticle } from './long-article.mjs';

/** @typedef {import('./dev-looks.mjs').LOOKS[number]} Look */
/** Holds an answer until it is opened. */
export function gate() {
  /** @type {(value?: unknown) => void} */ let open = () => {};
  const kept = new Promise((done) => { open = done; });
  return { kept, open: () => open() };
}

export const HERE = 'p6-2';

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
export const PLACE = `(() => { const block = document.querySelector('[data-block-id="${HERE}"]');
  const images = [...document.querySelectorAll('[data-slot=agility-canvas] img')];
  return { y: Math.round(scrollY), block: block && Math.round(block.getBoundingClientRect().top),
    images: images.filter(({ complete, naturalWidth }) => complete && naturalWidth).length }; })()`;

/** Between the browser and the server: pictures and the page itself arrive as late as `late` says, in ms, or once its
 * promise is kept, and the page not at all while it `fails`. With `parts` a picture says its size first, and the rest
 * of it, and the next picture, come later. The last picture is `broken`: it fails once the others are there.
 * @typedef {{ picture: number | Promise<unknown>, page: number | Promise<unknown>, fails: boolean, parts?: boolean,
 *   broken?: boolean }} Late
 * @param {import('node:test').TestContext} t @param {string} to @param {Late} late */
export async function slowly(t, to, late) {
  const { hostname, port } = new URL(to);
  const between = createServer(async (req, res) => {
    const picture = req.url?.startsWith('/media/');
    const draft = req.method === 'GET' && req.url === '/api/draft';
    const until = picture ? late.picture : draft ? late.page : 0;
    await (typeof until === 'number' ? pause(until) : until);
    // The browser has gone meanwhile. A request made for it now would never be sent, and would keep the server open.
    if (res.destroyed) return;
    if (draft && late.fails) {
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end('{"error":"The page could not be read."}');
    }
    if (picture && late.broken && req.url?.endsWith('?3')) {
      await pause(1200);
      return res.writeHead(404).end();
    }
    const ask = request({ hostname, port, path: req.url, method: req.method,
      headers: { ...req.headers, host: `${hostname}:${port}` } }, (answer) => {
      res.writeHead(answer.statusCode ?? 500, { ...answer.headers, ...(picture && { 'cache-control': 'no-store' }) });
      if (!picture || !late.parts) return answer.pipe(res);
      /** @type {Buffer[]} */ const bytes = [];
      answer.on('data', (chunk) => bytes.push(chunk));
      answer.on('end', async () => {
        const all = Buffer.concat(bytes);
        await pause(300 * Number(req.url?.at(-1)));
        res.write(all.subarray(0, 60));
        await pause(200);
        res.end(all.subarray(60));
      });
    });
    ask.on('error', () => res.destroy());
    res.on('close', () => ask.destroy());
    req.pipe(ask);
  });
  await new Promise((done) => between.listen(0, '127.0.0.1', () => done(null)));
  t.after(() => { between.closeAllConnections(); between.close(); });
  return `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (between.address()).port}/`;
}

/** @param {import('node:test').TestContext} t @param {Look} look */
export async function reader(t, look) {
  const tab = await devLooks(t), { evaluate, send, still, wait } = tab;
  /** @type {Late} */ const late = { picture: 0, page: 0, fails: false };
  await tab.open(look, withPictures());
  const url = await slowly(t, tab.server.url, late);
  await send('Page.navigate', { url });
  await wait(`location.href === '${url}' && ${EDITOR}?.readOnly === false && ${PLACE}.images === 3`);
  await evaluate('document.fonts.ready.then(() => true)');
  await still();
  await evaluate(`scrollBy({ top: document.querySelector('[data-block-id="${HERE}"]').getBoundingClientRect().top - 120,
    behavior: 'instant' })`);
  await still();
  // Not "interactive": the page's scripts run after that, so a test could look before the page had kept anything.
  const reload = async () => {
    await evaluate('window.__before = true');
    await send('Page.reload');
    await wait('!window.__before && document.readyState === "complete"');
  };
  const ready = async (images = 3) => {
    await wait(`${EDITOR}?.readOnly === false && ${PLACE}.images === ${images}
      && ${EDITOR}.style.minBlockSize === ''`, 30000);
    await evaluate('document.fonts.ready.then(() => true)');
    await still();
    return evaluate(PLACE);
  };
  return { ...tab, url, late, reload, ready };
}
