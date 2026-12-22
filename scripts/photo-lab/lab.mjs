// Freely licensed photos through the editor's own code at 120, 160, 200 and 240 KB, with several measures of what is
// lost, to find the one that tells a photo that looks worse from one that looks right.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { drawPhoto } from '../../test-support/photo-scene.mjs';
import { freePort, startChrome, stopOwnedChrome } from '../lib/chrome.mjs';

const C = 'https://upload.wikimedia.org/wikipedia/commons/', agent = { 'user-agent': 'photo-lab/1.0 (automated test)' };
const PHOTOS = { mist: 'd/db/Forest_trees_in_dense_mist.jpg', harbour: 'd/d8/Yokohama_harbour_pilot_boats_2.jpg',
  snow: '6/63/Marmolada%2C_Italy.jpg', green: 'd/db/Green_Mountain_Landscape_%28Unsplash%29.jpg',
  boats: '7/7f/Some_Boats_in_harbour.jpg', marina: 'e/e3/Valenica_Mar_Harbour_Spain_-_Image_with_boats_in_line_up.jpg',
  tree: '8/80/Tree_in_a_forest.jpg' };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const files = new Map();
async function get(name, url) {
  for (let i = 0; i < 3 && !files.has(name); i++) {
    await pause(4000 + i * 6000);
    const res = await fetch(url, { headers: agent });
    console.log(res.status, name);
    if (res.ok) files.set(name, Buffer.from(await res.arrayBuffer()));
  }
}
const api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url&pageids=';
const { query } = await (await fetch(`${api}105440593`, { headers: agent })).json();
await get('face', Object.values(query.pages)[0].imageinfo[0].url);
for (const [name, path] of Object.entries(PHOTOS)) await get(name, C + path);

const code = readFileSync('src/chrome/image-shrink.js', 'utf8').replace('../model/picture-likeness.js', '/like.js')
  .replace('CLEAR = 0.84', 'CLEAR = 0');
const like = readFileSync('src/model/picture-likeness.js', 'utf8');
const server = createServer((req, res) => {
  const size = /^\/(\d+|like)\.js$/.exec(req.url)?.[1], photo = files.get(req.url.slice(1));
  res.writeHead(200, { 'content-type': size ? 'text/javascript' : photo ? 'image/jpeg' : 'text/html' });
  res.end(size === 'like' ? like : size ? code
    : photo ?? '<!doctype html><title>lab</title>');
});
await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
const { port: at } = /** @type {import('node:net').AddressInfo} */ (server.address());

/** Runs in the page. */
async function measure({ photo, size, crop }) {
  const { shrinkPicture } = await import(`/${size}.js`);
  const small = (await shrinkPicture(/** @type {any} */ (globalThis), photo, async () => true)).blob;
  const [a, b] = [await createImageBitmap(photo), await createImageBitmap(small)];
  const w = Math.min(1808, a.width), h = Math.round(w * a.height / a.width);
  const draw = (from, x, y) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: x, height: y });
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(from, 0, 0, x, y);
    const { data } = context.getImageData(0, 0, x, y), light = new Float32Array(x * y);
    for (let i = 0; i < light.length; i++) {
      light[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    }
    return { canvas, light };
  };
  const one = draw(a, w, h), two = draw(b, w, h), all = [], quiet = [], kept = [];
  for (let y = 0; y + 8 <= h; y += 8) for (let x = 0; x + 8 <= w; x += 8) {
    let p = 0, q = 0, pp = 0, qq = 0, pq = 0;
    for (let i = 0; i < 64; i++) {
      const k = (y + (i >> 3)) * w + x + (i & 7), m = one.light[k], n = two.light[k];
      p += m / 64; q += n / 64; pp += m * m / 64; qq += n * n / 64; pq += m * n / 64;
    }
    const va = Math.max(0, pp - p * p), vb = Math.max(0, qq - q * q);
    const s = (2 * p * q + 6.5025) * (2 * (pq - p * q) + 58.5225) / ((p * p + q * q + 6.5025) * (va + vb + 58.5225));
    all.push(s);
    if (va > 4 && va < 100) quiet.push(s);
    if (va > 9) kept.push(Math.min(1, Math.sqrt(vb / va)));
  }
  const mean = (list) => list.reduce((sum, v) => sum + v, 0) / (list.length || 1);
  const share = (list, below) => list.filter((v) => v < below).length / (list.length || 1);
  // How much stronger brightness steps at the JPEG's own 8-pixel squares are than between them, in quiet places.
  const blocks = ({ light }, x, y) => {
    let edge = 0, inner = 0, e = 0, n = 0;
    for (let j = 0; j < y; j += 3) for (let i = 8; i + 8 < x; i++) {
      const k = j * x + i, step = Math.abs(light[k] - light[k - 1]);
      if (step > 10) continue;
      if (i % 8) { inner += step; n++; } else { edge += step; e++; }
    }
    return (edge / e) / (inner / n);
  };
  const sheet = Object.assign(document.createElement('canvas'), { width: 1400, height: 700 });
  const paint = sheet.getContext('2d');
  [one, two].forEach(({ canvas }, i) =>
    paint.drawImage(canvas, (w - 700) / 2, h * crop, 700, 700, i * 700, 0, 700, 700));
  const { pictureLikeness } = await import('/like.js');
  const at = (from, x) => {
    const y = Math.round(x * a.height / a.width), { canvas } = draw(from, x, y);
    return pictureLikeness(canvas.getContext('2d').getImageData(0, 0, x, y).data, half.get(x), x, y);
  };
  const half = new Map();
  const n = (v) => +v.toFixed(3);
  for (const x of [904, 678]) {
    const y = Math.round(x * a.height / a.width);
    half.set(x, draw(b, x, y).canvas.getContext('2d').getImageData(0, 0, x, y).data);
  }
  return { row: { at904: n(at(a, 904)), at678: n(at(a, 678)), size, bytes: small.size, wide: b.width, tall: b.height, mean: n(mean(all)),
    p5: n(all.sort((x, y) => x - y)[Math.floor(all.length / 20)]), lost: n(share(all, 0.6)), quiet: n(mean(quiet)),
    quietLost: n(share(quiet, 0.6)), quietShare: n(quiet.length / all.length), kept: n(mean(kept)),
    keptLow: n(share(kept, 0.5)), blocks: n(blocks(draw(b, b.width, b.height), b.width, b.height)) },
  sheet: sheet.toDataURL('image/jpeg', 0.93) };
}

const LOOK = { mist: [120], face: [120], harbour: [120], boats: [120], marina: [120], snow: [120], tree: [120] };
const MADE = [[20, 1600, 1200], [21, 1600, 1200], [22, 1600, 1200], [13, 2400, 1600], [30, 3024, 4032, 16],
  [1, 4032, 3024], [2, 3024, 4032], [10, 4032, 3024], [11, 3024, 4032], [14, 3024, 4032], [15, 2400, 1600]];
const port = await freePort(), pid = await startChrome(port), tab = await openTab(port, { timeoutMs: 120000 });
try {
  await tab.send('Page.navigate', { url: `http://127.0.0.1:${at}/` });
  await pause(1000);
  await tab.evaluate(`window.measure = ${measure}; window.drawPhoto = ${drawPhoto}; 0`);
  const run = async (name, source, sizes) => {
    for (const size of sizes) {
      const { row, sheet } = await tab.evaluate(`(async () => measure({ photo: ${source}, size: ${size},
        crop: ${name === 'face' ? 0.18 : 0.42} }))()`);
      console.log(`REAL ${name} ${JSON.stringify(row)}`);
      if (LOOK[name]?.includes(size)) {
        writeFileSync(`lab-out/${name}-${size}.jpg`, Buffer.from(sheet.split(',')[1], 'base64'));
      }
    }
  };
  for (const name of files.keys()) await run(name, `await (await fetch('/${name}')).blob()`, [120]);
  for (const [seed, width, height, grain = 5] of MADE) await run(`made-${seed}`, `await new Promise((done) =>
    drawPhoto({ seed: ${seed},
    width: ${width}, height: ${height}, grain: ${grain} }).toBlob(done, 'image/jpeg', 0.93))`, [120]);
} finally {
  await tab.close();
  await stopOwnedChrome(port, pid);
  server.close();
}
