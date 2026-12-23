// "The words are cut off" is said of words that are, whatever the font's own box. The font here is one the machine has,
// given the measures of Iowan Old Style Bold, the first font of an article on a Mac: 1.036 em above its line and 0.329
// below, its longest tail 0.26. A Mac was read with main's measuring at four heading sizes (MAC below): the test first
// checks that this font goes as far past its box as the real one did.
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

const LOCAL = ['Liberation Serif', 'LiberationSerif', 'Times New Roman'];
/** px past the box on a Mac, at 1440 px (h1, h2) and at 390 px (h1 on two lines, h2). */
const MAC = { 'mac-h1': 3, 'mac-h2': 3, 'mac-h1-two-lines': 2, 'mac-h2-narrow': 1 };
/** The article's h1 to h3 at 200 % text, 960 and 1544 px wide, in rem of 32 px. */
const LARGE = [2.05, 1.5625, 1.275, 2.23125, 1.678125, 1.365625];
/** Every letter shows: name, style, markup. Said to be cut before past-box.mjs. Sizes are in rem: 200 % text too. */
const WHOLE = [
  ['mac-h1', 'width: 46rem', 'A quiet day on the river'],
  ['mac-h2', 'width: 46rem; font-size: 1.875rem', 'Before you go'],
  ['mac-h1-two-lines', 'width: 20.375rem; font-size: 2rem', 'A quiet day on the river'],
  ['mac-h2-narrow', 'width: 20.375rem; font-size: 1.52734375rem', 'Before you go'],
  ...LARGE.map((size) => [`large-${size}`, `font-size: ${size}rem`, 'A day, gjpqy']),
  ['accents', '', 'Ås, façade og Égypt'],
  ['link', '', 'A <a href="#x">quiet</a> <em>day</em>'],
  ['clips-nothing', 'overflow: hidden', 'A boat'],
  ['own-height', 'height: 3rem', 'A quiet day'],
  ['nested', 'line-height: 1.25', '<div><div>A quiet</div><div>day</div></div>'],
  ['list', '', '<ul><li>A quiet day</li><li>A long day</li></ul>'],
  ['over-the-top', 'line-height: 1', 'BIỂN Å'],
  ['tail-in-the-air', 'line-height: 1.16', 'A long day'],
];
/** Something is out of sight or outside its box, or it can't be told. Said to be cut before and after. */
const CUT = [
  // The next block starts right under it, so the tails stand in that one.
  ['tail-in-a-neighbour', 'line-height: 1.16; margin-bottom: 0', 'A long day'],
  ['accents-hidden', 'line-height: 1; overflow: hidden', 'BIỂN'],
  ['line-outside', 'width: 16rem; height: 3rem', 'A quiet day on the river'],
  ['line-hidden', 'width: 16rem; height: 3rem; overflow: hidden', 'A quiet day on the river'],
  ['half-a-line', 'width: 16rem; height: 4.375rem; overflow: hidden', 'A quiet day on the river'],
  ['tail-hidden', 'height: 2.375rem; overflow: hidden', 'A long day'],
  ['tail-outside', 'height: 2.375rem', 'A long day'],
  ['cedilla', 'height: 2.375rem; overflow: hidden', 'ça va'],
  ['arabic', 'height: 2.25rem; overflow: hidden', 'حج عج'],
  ['underline', 'height: 2.375rem; overflow: hidden', '<u>A boat</u>'],
  ['underline-unread', '', '<u style="text-underline-offset: calc(5% + 1em)">A boat</u>'],
  ['second-line', 'height: 2.375rem; font-size: 1.25rem', 'One<br>two'],
  ['hidden-inside', '', '<div style="height: 2.375rem; overflow: hidden">A long day</div><div>A boat</div>'],
  ['side-cut', '',
    '<div style="width: 5rem; overflow: hidden; white-space: nowrap">A quiet day</div><div>A boat</div>'],
  ['clamp', 'width: 16rem; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1',
    'A quiet day on the river'],
  ['shadow-root', 'width: 16rem; height: 3rem; overflow: hidden',
    '<x-words><template shadowrootmode="open">A quiet day on the river</template></x-words>'],
  ['drawn-by-style', 'height: 3rem; overflow: hidden', '<span class="drawn"></span>'],
  ['picture-top', 'overflow: hidden', '<svg width="40" height="90" style="margin-top: -60px"></svg> A boat'],
  ['on-itself', '', '<div>A quiet day</div><div style="margin-top: -2.5rem">Another day</div>'],
  ['lines-meet', 'width: 16rem; line-height: 1.05', 'A long day by Ås'],
  ['tight', 'line-height: 0.6; overflow: hidden', 'A boat'],
  ['capitals-by-style', 'text-transform: uppercase', 'A boat'],
  ['marked-letters', 'text-emphasis: dot', 'A boat'],
  ['first-line', '', 'A boat'],
  ['mark-hidden', 'overflow: hidden', '<ul><li>A boat</li></ul>'],
  ['block-inside', 'height: 3rem', '<div style="height: 5rem">A quiet day</div>'],
  ['picture', 'height: 3rem', '<svg width="40" height="190"></svg>'],
  ['drawn-after', 'position: relative', 'A quiet day'],
  ['one-word', 'width: 7rem', 'Riverbankside'],
  // Pulled up to the block before, so the accents stand in it. Last, since it must not come under one that is whole.
  ['over-a-neighbour', 'line-height: 1; margin-top: -200px', 'BIỂN Å'],
];
const TALL = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='190'/%3E";
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Tall font</title><style>
  @font-face { font-family: Tall; src: ${LOCAL.map((name) => `local('${name}')`).join(', ')};
    size-adjust: 120%; ascent-override: 86.3%; descent-override: 27.4%; line-gap-override: 0%; }
  body { margin: 0; font: 16px/1.5 sans-serif; color: #1a1a1a; background: #ffffff; }
  section > div { margin: 0 0 200px; font: 700 2.5rem/1.18 Tall; }
  ul { margin: 0; }
  .drawn { content: url("${TALL}"); }
  [data-block=first-line]::first-line { font-size: 3.5rem; }
  [data-block=drawn-after]::after { content: ''; position: absolute; top: 100%; left: 0;
    width: 40px; height: 30px; background: #1a1a1a; }
</style></head><body><section data-section="body">
${[...WHOLE, ...CUT].map(([id, style, html]) =>
    `<div data-block="${id}" style="${style}">${html}</div>`).join('\n')}
</section></body></html>`;
// How far each block goes past its box by Chrome's count, and the font's measures at 40 px.
const READ = `(async () => { await document.fonts.ready;
  const there = [...document.fonts].some((f) => f.status === 'loaded');
  if (!there || document.readyState !== 'complete') return null;
  const pen = document.createElement('canvas').getContext('2d');
  pen.font = '700 40px Tall';
  const m = pen.measureText('gjpqy');
  return { up: Math.round(m.fontBoundingBoxAscent), down: Math.round(m.fontBoundingBoxDescent),
    tail: m.actualBoundingBoxDescent, over: Object.fromEntries([...document.querySelectorAll('[data-block]')]
      .map((el) => [el.dataset.block, el.scrollHeight - el.clientHeight])) }; })()`;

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

  /** The page as Chrome draws it, at a width and a text size. @param {number} width @param {number} fontPx */
  async function read(width, fontPx) {
    const page = await openPage(port);
    try {
      await page.send('Emulation.setDeviceMetricsOverride',
        { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await page.send('Page.setFontSizes', { fontSizes: { standard: fontPx, fixed: fontPx } });
      await page.send('Page.navigate', { url: pathToFileURL(file).href });
      for (let i = 0; i < 100; i += 1) {
        const got = await page.evaluate(READ).catch(() => null);
        if (got) return got;
        await new Promise((done) => setTimeout(done, 50));
      }
      return assert.fail(`none of these fonts is on this machine: ${LOCAL.join(', ')}`);
    } finally {
      await page.close();
    }
  }

  test("the font measures as the Mac's, and Chrome counts its box past every block, at 200 % text too", async () => {
    const { up, down, tail, over } = await read(1440, 16);
    assert.deepEqual([up, down], [41, 13], 'px above and below the line at 40 px');
    assert.ok(tail >= 10 && tail <= 12, `the tails are ${tail} px at 40 px, 10.4 on a Mac`);
    // Chrome rounds the box where it stands on the page, so the same heading may count a pixel more or less.
    for (const [id, px] of Object.entries(MAC)) {
      assert.ok(Math.abs(over[id] - px) <= 1, `${id}: ${over[id]} px past its box, ${px} on a Mac`);
    }
    const twice = (await read(960, 32)).over;
    for (const [size, page] of /** @type {[string, any][]} */ ([['100 %', over], ['200 %', twice]])) {
      for (const [id] of WHOLE) assert.ok(page[id] > 0, `${size}: ${id} doesn't try the font's box`);
    }
  });

  const pages = [['100 % text', FRAMES, () => snapshot], ['200 % text', LARGE_FRAMES, () => large]];
  for (const [size, frames, measured] of /** @type {[string, typeof FRAMES, () => any][]} */ (pages)) {
    test(`words that all show are not cut off, and words that are cut still are: ${size}`, () => {
      for (const { name, w } of frames) {
        const cut = measured().frames[name][w].boxes.filter((b) => b.content_w > b.w || b.content_h > b.h);
        assert.deepEqual(cut.map((b) => b.block), CUT.map(([id]) => id), `${w} px`);
      }
    });
  }

  test('the judge says so of each of them, and of nothing else', () => {
    const law = judge({ ...snapshot, canvas_frames: snapshot.frames }).laws.find(({ id }) => id === 'clipped-text');
    assert.deepEqual(law, { id: 'clipped-text', status: 'fail', measured: CUT.length * FRAMES.length, threshold: 0 });
  });
});
