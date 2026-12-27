// The picture in the case of a press on a panel control right after a save (text-owner-panel.mjs): its host, and the
// wait for it. When it doesn't come, the case says what was seen: in the page, on the server and by the picture's host.
import { createServer } from 'node:http';
import { until } from './dev-editor-tab.mjs';

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">'
  + '<rect width="800" height="800"/></svg>';
/** So many requests are told of, the last ones. */
const LAST = 6;

/** A picture whose size nobody stored, on a host that lets no browser keep it. */
export async function pictures() {
  let held = false, asked = 0;
  /** @type {(() => void)[]} */ let waiting = [];
  /** @type {{ at: number, held: boolean, end: string }[]} */ const requests = [];
  const server = createServer((_, res) => {
    const one = { at: performance.now(), held, end: 'no answer yet' };
    requests.push(one);
    res.on('close', () => { one.end = res.writableFinished ? 'answered 200' : 'cut off before its answer'; });
    const answer = () => {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      res.end(PICTURE);
    };
    if (!held) return answer();
    asked++;
    waiting.push(answer);
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    src: `http://127.0.0.1:${port}/picture.svg`, get asked() { return asked; },
    hold() { held = true; asked = 0; },
    letGo() {
      held = false;
      for (const answer of waiting) answer();
      waiting = [];
    },
    /** How often the picture was asked for, and what became of the last requests. `held`: it had to wait. */
    told: () => ({ count: requests.length, last: requests.slice(-LAST).map(({ at, ...one }) =>
      ({ msAgo: Math.round(performance.now() - at), ...one })) }),
    close() { server.closeAllConnections(); server.close(); },
  };
}

/** Every picture in the page. One whose address didn't load is complete, has no width and is hidden. */
export const IMAGES = `[...document.images].map((img) => ({ src: String(img.getAttribute('src')).slice(0, 100),
  width: img.naturalWidth, complete: img.complete, hidden: img.style.display === 'none' }))`;

/** Until the picture is in the page and has its size. If it doesn't come, the error's `saw` says what there was.
 * @param {{ evaluate: (code: string) => Promise<any>, server: { stored: () => Promise<any> } }} a
 * @param {Pick<Awaited<ReturnType<typeof pictures>>, 'src' | 'told'>} host
 * @param {object} when how far the case had come @param {number} [ms] */
export async function shown(a, host, when, ms) {
  const width = `[...document.images].find((img) => img.src === '${host.src}')?.naturalWidth`;
  try {
    await until(() => a.evaluate(`${width} > 0`), 'the picture', ms);
  } catch (error) {
    // What can't be asked says so, and never hides the error.
    const ask = (/** @type {() => Promise<unknown>} */ look) =>
      look().catch((/** @type {any} */ why) => `can't be asked: ${why?.message ?? why}`);
    const requests = host.told(), images = await ask(() => a.evaluate(IMAGES));
    const stored = await ask(async () => (await a.server.stored()).blocks
      .find((/** @type {any} */ { id }) => id === 'photo')?.src ?? 'no picture');
    throw Object.assign(error, { saw: { ...when, wanted: host.src, images, stored, requests } });
  }
}
