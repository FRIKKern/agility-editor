// "The words are cut off" is said of words that are, whatever the font's own box. The font here is one the machine has,
// with its box made as tall as Iowan Old Style's (1.37 em), so a machine without that font sees what a Mac sees.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromeUp, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { LARGE_FRAMES, LARGE_PX } from '../../scripts/lib/large-text.mjs';
import { judge } from '../judge.mjs';
import { openPage } from './cdp.mjs';
import { FRAMES, measurePage } from './measure.mjs';

const LOCAL = ['Liberation Serif', 'LiberationSerif', 'Noto Serif', 'DejaVu Serif', 'Times New Roman', 'Georgia'];
/** Every letter shows: name, style, markup. Said to be cut before past-box.mjs. Sizes are in rem: 200 % text too. */
const WHOLE = [
  ['heading', '', 'A quiet day on the river'],
  ['two-lines', 'width: 16rem', 'A quiet day on the river'],
  ['accents', '', 'Ås, façade og Égypt'],
  ['link', '', 'A <a href="#x">quiet</a> <em>day</em>'],
  ['clips-nothing', 'overflow: hidden', 'A quiet day'],
  ['own-height', 'height: 3rem', 'A quiet day'],
  ['nested', 'line-height: 1.25', '<div><div>A quiet</div><div>day</div></div>'],
  ['over-the-top', 'line-height: 1', 'BIỂN ÅRE'],
];
/** Something is out of sight or outside its box, or it can't be told. Said to be cut before and after. */
const CUT = [
  // Pulled up to the block before, so the accents stand in it.
  ['over-a-neighbour', 'line-height: 1; margin-top: -200px', 'BIỂN ÅRE'],
  ['accents-hidden', 'line-height: 1; overflow: hidden', 'BIỂN'],
  ['line-outside', 'width: 16rem; height: 3rem', 'A quiet day on the river'],
  ['line-hidden', 'width: 16rem; height: 3rem; overflow: hidden', 'A quiet day on the river'],
  ['half-a-line', 'width: 16rem; height: 4.375rem; overflow: hidden', 'A quiet day on the river'],
  ['tail-hidden', 'height: 2.375rem; overflow: hidden', 'A long day'],
  ['tail-outside', 'height: 2.375rem', 'A long day'],
  ['cedilla', 'height: 2.375rem; overflow: hidden', 'ça va'],
  ['arabic', 'height: 2.25rem; overflow: hidden', 'حج عج'],
  ['underline', 'height: 2.375rem; overflow: hidden', '<u>A boat</u>'],
  ['second-line', 'height: 2.375rem; font-size: 1.25rem', 'One<br>two'],
  ['hidden-inside', '', '<div style="height: 2.375rem; overflow: hidden">A long day</div><div>A boat</div>'],
  ['tight', 'line-height: 0.6; overflow: hidden', 'A boat'],
  ['capitals-by-style', 'text-transform: uppercase', 'A boat'],
  ['block-inside', 'height: 3rem', '<div style="height: 5rem">A quiet day</div>'],
  ['picture', 'height: 3rem', '<svg width="40" height="190"></svg>'],
  ['drawn-after', 'position: relative', 'A quiet day'],
  ['one-word', 'width: 7rem', 'Riverbankside'],
];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Tall font</title><style>
  @font-face { font-family: Tall; src: ${LOCAL.map((name) => `local('${name}')`).join(', ')};
    ascent-override: 96%; descent-override: 41%; line-gap-override: 0%; }
  body { margin: 0; font: 16px/1.5 sans-serif; color: #1a1a1a; background: #ffffff; }
  section > div { margin: 0 0 200px; font: 400 2.5rem/1.18 Tall; }
  [data-block=drawn-after]::after { content: ''; position: absolute; top: 100%; left: 0;
    width: 40px; height: 30px; background: #1a1a1a; }
</style></head><body><section data-section="body">
${[...WHOLE, ...CUT].map(([id, style, html]) =>
    `<div data-block="${id}" style="${style}">${html}</div>`).join('\n')}
</section></body></html>`;

// No Chrome is a failure, not a skip: a skipped proof would read as a held one.
describe('cut-off words under a font with a tall box, in headless Chrome', () => {
  const port = 9900 + (process.pid % 90);
  let pid = null, dir = '', file = '';
  /** @type {any} */ let snapshot, large;
  before(async (t) => {
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome: not ours to measure with or stop`);
    dir = await mkdtemp(join(tmpdir(), 'past-box-'));
    file = join(dir, 'tall.html');
    await writeFile(file, PAGE);
    pid = await startChrome(port, { signal: t.signal });
    snapshot = await measurePage(file, { port });
    large = await measurePage(file, { port, frames: LARGE_FRAMES, fontPx: LARGE_PX });
  });
  after(async () => {
    await stopOwnedChrome(port, pid);
    await rm(dir, { recursive: true, force: true });
  });

  test('the font is there, and Chrome counts its box past every block', async () => {
    const page = await openPage(port);
    try {
      await page.send('Page.navigate', { url: pathToFileURL(file).href });
      let over = null;
      for (let i = 0; i < 100 && !over; i += 1) {
        over = await page.evaluate(`(async () => { await document.fonts.ready;
          const there = [...document.fonts].some((f) => f.status === 'loaded');
          if (!there || document.readyState !== 'complete') return null;
          return Object.fromEntries([...document.querySelectorAll('[data-block]')].map((el) =>
            [el.dataset.block, el.scrollHeight - el.clientHeight])); })()`).catch(() => null);
        if (!over) await new Promise((done) => setTimeout(done, 50));
      }
      assert.ok(over, `none of these fonts is on this machine: ${LOCAL.join(', ')}`);
      for (const [id] of WHOLE) assert.ok(over[id] > 0, `${id} doesn't try the font's box: ${JSON.stringify(over)}`);
    } finally {
      await page.close();
    }
  });

  const pages = [['100 % text', FRAMES, () => snapshot], ['200 % text', LARGE_FRAMES, () => large]];
  for (const [size, frames, read] of /** @type {[string, typeof FRAMES, () => any][]} */ (pages)) {
    test(`words that all show are not cut off, and words that are cut still are: ${size}`, () => {
      for (const { name, w } of frames) {
        const cut = read().frames[name][w].boxes.filter((b) => b.content_w > b.w || b.content_h > b.h);
        assert.deepEqual(cut.map((b) => b.block), CUT.map(([id]) => id), `${w} px`);
      }
    });
  }

  test('the judge says so of each of them, and of nothing else', () => {
    const law = judge({ ...snapshot, canvas_frames: snapshot.frames }).laws.find(({ id }) => id === 'clipped-text');
    assert.deepEqual(law, { id: 'clipped-text', status: 'fail', measured: CUT.length * FRAMES.length, threshold: 0 });
  });
});
