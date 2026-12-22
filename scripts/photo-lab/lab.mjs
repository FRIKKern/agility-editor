// Real CC0 photos and a soft skin-coloured patch through the editor's own code, at two lowest qualities.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { comparePictures } from '../../test-support/photo-files.mjs';
import { freePort, startChrome, stopOwnedChrome } from '../lib/chrome.mjs';

const C = 'https://upload.wikimedia.org/wikipedia/commons/';
const PHOTOS = [['harbour', 'd/d8/Yokohama_harbour_pilot_boats_2.jpg'], ['snow', '6/63/Marmolada%2C_Italy.jpg'],
  ['green', 'd/db/Green_Mountain_Landscape_%28Unsplash%29.jpg'], ['mist', 'd/db/Forest_trees_in_dense_mist.jpg']];
const files = new Map();
for (const [name, path] of PHOTOS) for (let i = 0; i < 3 && !files.has(name); i++) {
  await new Promise((done) => setTimeout(done, 6000));
  const res = await fetch(C + path, { headers: { 'user-agent': 'photo-lab/1.0 (automated test)' } });
  console.log(res.status, name);
  if (res.ok) files.set(name, Buffer.from(await res.arrayBuffer()));
}
const code = readFileSync('src/chrome/image-shrink.js', 'utf8');
const server = createServer((req, res) => {
  const js = req.url === '/new.js' ? code
    : req.url === '/low.js' ? code.replace('COARSEST = 0.35', 'COARSEST = 0.2') : '';
  const photo = files.get(req.url.slice(1));
  res.writeHead(200, { 'content-type': js ? 'text/javascript' : photo ? 'image/jpeg' : 'text/html' });
  res.end(js || photo || '<!doctype html><title>lab</title>');
});
await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
const { port: at } = /** @type {import('node:net').AddressInfo} */ (server.address());
const port = await freePort(), pid = await startChrome(port), tab = await openTab(port, { timeoutMs: 120000 });
try {
  await tab.send('Page.navigate', { url: `http://127.0.0.1:${at}/` });
  await new Promise((done) => setTimeout(done, 1000));
  await tab.evaluate(`window.comparePictures = ${comparePictures}; window.url = (blob) => new Promise((done) => {
    const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(blob); }); 0`);
  for (const name of [...files.keys(), 'skin']) for (const file of ['new', 'low']) {
    const seen = await tab.evaluate(`(async () => {
      let photo;
      if ('${name}' === 'skin') {
        const canvas = Object.assign(document.createElement('canvas'), { width: 4032, height: 3024 });
        const context = canvas.getContext('2d'), soft = context.createRadialGradient(2200, 1300, 100, 2000, 1500, 2600);
        ['#f3cdb4', '#e0ab8c', '#b97f62', '#5d3b2d'].forEach((colour, i) => soft.addColorStop(i / 3, colour));
        context.fillStyle = soft;
        context.fillRect(0, 0, 4032, 3024);
        const data = context.getImageData(0, 0, 4032, 3024);
        for (let i = 0; i < data.data.length; i += 4) {
          const v = (Math.random() + Math.random() - 1) * 6;
          data.data[i] += v; data.data[i + 1] += v; data.data[i + 2] += v;
        }
        context.putImageData(data, 0, 0);
        photo = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.93));
      } else photo = await (await fetch('/${name}')).blob();
      const { shrinkPicture } = await import('/${file}.js');
      const small = await shrinkPicture(window, photo, async () => true);
      return { type: small.type, bytes: small.size, from: photo.size,
        ...await comparePictures({ original: await url(photo), stored: await url(small), shown: 1808 }) };
    })()`);
    writeFileSync(`lab-out/real-${name}-${file}.jpg`, Buffer.from(seen.sheet.split(',')[1], 'base64'));
    console.log(`REAL ${name} ${file} ${seen.type} ${seen.from} -> ${seen.bytes} ${seen.width}x${seen.height} `
      + `${seen.alike.toFixed(3)} ${seen.worst.toFixed(3)}`);
  }
} finally {
  await tab.close();
  await stopOwnedChrome(port, pid);
  server.close();
}
