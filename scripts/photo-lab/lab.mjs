import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { freePort, startChrome, stopOwnedChrome } from '../lib/chrome.mjs';
import { drawPhoto } from '../../test-support/photo-scene.mjs';

const C = 'https://upload.wikimedia.org/wikipedia/commons/';
const PHOTOS = ['d/db/Green_Mountain_Landscape_%28Unsplash%29.jpg', '6/63/Marmolada%2C_Italy.jpg',
  '9/97/Mountain_landscape_near_Los_Silos%2C_Tenerife%2C_Canary_Islands%2C_Spain_01.jpg',
  '7/7f/Some_Boats_in_harbour.jpg', 'e/e3/Valenica_Mar_Harbour_Spain_-_Image_with_boats_in_line_up.jpg',
  'd/d8/Yokohama_harbour_pilot_boats_2.jpg', '8/80/Tree_in_a_forest.jpg', 'd/db/Forest_trees_in_dense_mist.jpg'];
const files = [];
for (const p of PHOTOS) {
  const res = await fetch(C + p, { headers: { 'user-agent': 'photo-lab/1.0 (automated test)' } });
  console.log(res.status, p);
  if (res.ok) files.push([p.split('/').pop().slice(0, 18), Buffer.from(await res.arrayBuffer())]);
  await new Promise((r) => setTimeout(r, 1500));
}
await mkdir('lab-out', { recursive: true });
const server = createServer((req, res) => {
  const m = /^\/p\/(\d+)$/.exec(req.url);
  if (m) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(files[+m[1]][1]); }
  if (req.method === 'POST') {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', async () => { await writeFile(`lab-out/${req.url.slice(1)}`, Buffer.concat(parts)); res.end(); });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>lab</title>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = await freePort(), pid = await startChrome(port), tab = await openTab(port, { timeoutMs: 280000 });
await tab.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
await new Promise((r) => setTimeout(r, 1000));
await tab.evaluate(`window.drawPhoto = ${drawPhoto}; 0`);
await tab.evaluate(`(${() => {
  const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  window.fit = (from, w, h) => {
    const c = sheet(w, h), x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, w, h); return c;
  };
  window.blob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
  const grey = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, g = new Float32Array(d.length / 4);
    for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114; return g; };
  window.ssim = (a, b) => {
    const ga = grey(a), gb = grey(b), W = a.width, H = a.height, all = [];
    for (let y = 0; y + 8 <= H; y += 8) for (let x = 0; x + 8 <= W; x += 8) {
      let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const p = ga[(y + j) * W + x + i], q = gb[(y + j) * W + x + i];
        sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
      const ma = sa / 64, mb = sb / 64, va = aa / 64 - ma * ma, vb = bb / 64 - mb * mb, cov = ab / 64 - ma * mb;
      all.push((2 * ma * mb + 6.5025) * (2 * cov + 58.5225) / ((ma * ma + mb * mb + 6.5025) * (va + vb + 58.5225)));
    }
    all.sort((p, q) => p - q);
    return [all.reduce((s, v) => s + v, 0) / all.length, all[Math.floor(all.length * .05)]].map((v) => +v.toFixed(3));
  };
  window.save = async (name, c) => fetch('/' + name, { method: 'POST', body: await blob(c, 'image/jpeg', .95) });
  window.run = async (name, src) => {
    const t0 = performance.now(), full = await createImageBitmap(src), decode = performance.now() - t0, out = [];
    const shown = Math.min(1808, full.width), H = (w) => Math.round(full.height * w / full.width);
    const ref = fit(full, shown, H(shown)), ref1 = fit(full, 904, H(904)), made = {};
    for (const type of ['image/webp', 'image/jpeg']) for (const w of [1808, 1600, 1356, 1200, 1085, 904]) for (const cap of [120000]) {
      const t = performance.now(), c = fit(full, w, H(w)); let lo = .05, hi = .92, best = null, q = 0, n = 0;
      for (; n < 7; n++) { const mid = (lo + hi) / 2, b = await blob(c, type, mid); if (b.size <= cap) { best = b; q = mid; lo = mid; } else hi = mid; }
      const ms = Math.round(performance.now() - t);
      if (!best) { out.push([type.slice(6), w, 'none']); continue; }
      const back = await createImageBitmap(best);
      made[type.slice(6) + w] = back;
      out.push([type.slice(6), w, +q.toFixed(2), best.size, 'x2', ...ssim(ref, fit(back, ref.width, ref.height)), 'x1', ...ssim(ref1, fit(back, 904, H(904))), ms / n | 0]);
    }
    // What a plain good encoding needs, to judge the budget by.
    const free = [];
    for (const [w, q] of [[1808, .6], [1808, .75], [1356, .75], [1356, .85]]) { const b = await blob(fit(full, w, H(w)), 'image/webp', q); free.push([w, q, b.size, ...ssim(ref, fit(await createImageBitmap(b), ref.width, ref.height))]); }
    const cw = 600, ch = 700, x = (ref.width - cw) / 2, y = Math.min(ref.height - ch, ref.height * .4), s = sheet(cw * 4, ch), k = s.getContext('2d');
    k.imageSmoothingQuality = 'high';
    [ref, made.webp1808, made.webp1356, made.jpeg1356].forEach((im, i) => { if (!im) return; const r = im.width / ref.width; k.drawImage(im, x * r, y * r, cw * r, ch * r, i * cw, 0, cw, ch); });
    await save(name + '.jpg', s);
    return { name, w: full.width, h: full.height, bytes: src.size, decode: Math.round(decode), out, free };
  };
}})()`);
const show = (r) => { console.log(`\n## ${r.name} ${r.w}x${r.h} ${r.bytes} decode ${r.decode} ms`); r.out.forEach((o) => console.log(o.join(' '))); console.log('free', JSON.stringify(r.free)); };
try {
  for (let i = 0; i < files.length; i++) show(await tab.evaluate(`fetch('/p/${i}').then((r) => r.blob()).then((b) => run(${JSON.stringify('real-' + files[i][0].replace(/\W/g, ''))}, b))`));
  for (const [w, h, seed, grain] of [[4032, 3024, 1, 5], [3024, 4032, 2, 5], [4032, 3024, 3, 3]])
    show(await tab.evaluate(`(async () => { const t = performance.now(), c = drawPhoto({ width: ${w}, height: ${h}, seed: ${seed}, grain: ${grain} }); console.log(performance.now() - t); const b = await blob(c, 'image/jpeg', .92); return run('made-${seed}', b); })()`));
} finally { await tab.close(); await stopOwnedChrome(port, pid); server.close(); }
