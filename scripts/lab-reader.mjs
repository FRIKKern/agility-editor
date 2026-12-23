// LAB: the reader's own page, at 100 % and 200 % text. The first two blocks must pass and the rest must be cut off.
import { FRAMES, measurePage } from '../judge/browser/measure.mjs';
import { openPage } from '../judge/browser/cdp.mjs';
import { LARGE_FRAMES, LARGE_PX } from './lib/large-text.mjs';
import { freePort, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { pathToFileURL } from 'node:url';
const file = 'scripts/lab-reader.html', port = await freePort(), pid = await startChrome(port);
let bad = 0;
try {
  const page = await openPage(port);
  await page.send('Page.navigate', { url: pathToFileURL(file).href });
  await new Promise((done) => setTimeout(done, 1500));
  console.log('reader page, font at 40 px:', await page.evaluate(`(async () => { await document.fonts.ready;
    const pen = document.createElement('canvas').getContext('2d'); pen.font = '700 40px Real';
    const m = pen.measureText('gjpqy');
    return JSON.stringify([m.fontBoundingBoxAscent, m.fontBoundingBoxDescent, m.actualBoundingBoxDescent]); })()`));
  await page.close();
  for (const [size, frames, fontPx] of [['100 %', FRAMES, undefined], ['200 %', LARGE_FRAMES, LARGE_PX]]) {
    const shot = await measurePage(file, { port, frames, fontPx });
    for (const widths of Object.values(shot.frames)) for (const [w, { boxes }] of Object.entries(widths)) {
      const row = boxes.map((b) => [b.block, Math.round(b.content_h - b.h), Math.round(b.content_w - b.w)]);
      const wrong = row.filter(([id, h, side]) => (h > 0 || side > 0) === id.startsWith('real'));
      console.log(size, w, JSON.stringify(row), wrong.length ? `LAB WRONG: ${wrong.map(([id]) => id)}` : 'as it should');
      bad += wrong.length;
    }
  }
} finally { await stopOwnedChrome(port, pid); }
process.exit(bad ? 1 : 0);
