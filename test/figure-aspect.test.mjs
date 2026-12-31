// A figure keeps its box before its picture loads, on every Web renderer: the canvas (src/canvas/figure.js), /live
// (scripts/lib/dev-live-page.mjs) and the site's live page (scripts/lib/live-page.mjs). A shape lock crops the picture
// to its shape, around the frame's focal point when there is one (M3.3), and the refused, empty and unloaded frames
// take that shape too; a picture size goes out as width and height. A malformed value changes nothing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  buildFigure, figureCropStyle, figureHtml, REFUSED, REFUSED_SLOT, UNLOADED, UNLOADED_SLOT, unshownFrame,
} from '../src/canvas/figure.js';
import { createM1Page } from '../src/model/m1-page.js';
import { escapeHtml } from '../scripts/lib/barkui-serve.mjs';
import { frameCss, renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveCss, renderLiveHtml } from '../scripts/lib/live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document, Event } = new JSDOM('<!doctype html>').window;

const MARK = 'data-block="img"';
const FRAME = 'box-sizing: border-box; padding: var(--agility-unit); text-align: center';
const figure = { id: 'img', type: 'figure', src: '/ridge.png', alt: 'A ridge at dusk.', caption: 'The ridge.' };
const FOCAL = { area: /** @type {[number, number, number, number]} */ ([1, 1, 2, 2]), focal: /** @type {[number,
  number]} */ ([0.3, 0.7]) };

/** The canvas figure in `place`, and the live figure, from the same block. @param {any} block @param {any} [place] */
function both(block, place) {
  return { canvas: buildFigure(document, block, place), live: figureHtml(block, { mark: MARK, escape: escapeHtml }) };
}

/** The live figure's image as an element. @param {string} html */
function liveImage(html) {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return /** @type {HTMLImageElement | null} */ (holder.querySelector('img'));
}

test('a lock crops the picture to its shape on the canvas and the live page, alike', () => {
  for (const [aspect, ratio] of [['16:9', '16 / 9'], ['4:3', '4 / 3'], ['1:1', '1 / 1'], ['3:4', '3 / 4']]) {
    const style = `width: 100%; aspect-ratio: ${ratio}; object-fit: cover;`;
    const { canvas, live } = both({ ...figure, aspect });
    assert.equal(canvas.querySelector('img')?.getAttribute('style'), style, aspect);
    assert.equal(liveImage(live)?.getAttribute('style'), style, aspect);
    assert.equal(canvas.outerHTML, live.replace(` ${MARK}`, ''), `${aspect}: the two draw alike`);
  }
  // 'auto', or no lock: the picture keeps its own shape, exactly as before.
  for (const aspect of [undefined, 'auto']) {
    const { canvas, live } = both({ ...figure, aspect });
    assert.equal(canvas.querySelector('img')?.getAttribute('style'), 'width: 100%;');
    assert.equal(live, `<figure><img ${MARK} src="/ridge.png" alt="A ridge at dusk." style="width: 100%;">`
      + '<figcaption dir="auto">The ridge.</figcaption></figure>');
  }
});

test('a frame’s focal crop takes the lock’s shape and keeps 2:1 without one (M3.3)', () => {
  assert.equal(figureCropStyle(FOCAL), 'aspect-ratio: 2 / 1; object-fit: cover; object-position: 30% 70%;');
  assert.equal(figureCropStyle(FOCAL, figure), 'aspect-ratio: 2 / 1; object-fit: cover; object-position: 30% 70%;');
  assert.equal(figureCropStyle(FOCAL, { ...figure, aspect: '3:4' }),
    'aspect-ratio: 3 / 4; object-fit: cover; object-position: 30% 70%;');
  assert.equal(figureCropStyle(FOCAL, { ...figure, width: 800, height: 600 }),
    'aspect-ratio: 2 / 1; object-fit: cover; object-position: 30% 70%;', 'a size is not a lock');
  assert.equal(figureCropStyle({ area: FOCAL.area }, { ...figure, aspect: '1:1' }), '', 'no focal point, no crop');
  const canvas = buildFigure(document, { ...figure, aspect: '4:3' }, FOCAL);
  assert.equal(canvas.querySelector('img')?.getAttribute('style'),
    'width: 100%; aspect-ratio: 4 / 3; object-fit: cover; object-position: 30% 70%;');
});

test('a picture size goes out as width and height on both, with no inline shape a frame’s crop would lose to', () => {
  const block = { ...figure, width: 1200, height: 675 };
  const { canvas, live } = both(block);
  for (const img of [canvas.querySelector('img'), liveImage(live)]) {
    assert.equal(img?.getAttribute('width'), '1200');
    assert.equal(img?.getAttribute('height'), '675');
    assert.equal(img?.getAttribute('style'), 'width: 100%;');
  }
  assert.equal(canvas.outerHTML, live.replace(` ${MARK}`, ''));
  // The focal crop stays the frame's 2:1 on the canvas; the live page's frame rules set it on an image that has no
  // inline aspect-ratio to override it.
  assert.equal(both(block, FOCAL).canvas.querySelector('img')?.getAttribute('style'),
    'width: 100%; aspect-ratio: 2 / 1; object-fit: cover; object-position: 30% 70%;');
});

test('malformed locks and sizes, and values that try to write markup, change nothing', () => {
  const plain = both(figure);
  for (const extra of [{ aspect: '7:5' }, { aspect: 'constructor' }, { aspect: '__proto__' }, { aspect: ['16:9'] },
    { aspect: '16:9; background: url(javascript:alert(1))' }, { aspect: '16:9" onerror="alert(1)' },
    { width: NaN, height: 600 }, { width: 0, height: 600 }, { width: -800, height: 600 }, { width: Infinity, height: 1 },
    { width: 800.5, height: 600 }, { width: '800" onerror="alert(1)', height: 600 }, { width: 800 }]) {
    const { canvas, live } = both({ ...figure, ...extra });
    assert.equal(canvas.outerHTML, plain.canvas.outerHTML, JSON.stringify(extra));
    assert.equal(live, plain.live, JSON.stringify(extra));
  }
  let read = 0;
  const getter = Object.defineProperty({ ...figure }, 'aspect', { get: () => (read++, '16:9') });
  assert.equal(both(getter).live, plain.live);
  assert.equal(read, 0, 'a getter is never read');
});

test('a refused or empty picture’s frame takes the lock’s shape, and the canvas and live frames still swap alike', () => {
  const block = { ...figure, aspect: '16:9' };
  const shaped = `style="${FRAME}; aspect-ratio: 16 / 9;"`;
  for (const src of ['hero.jpg', 'javascript:alert(1)', 'data:text/html;base64,PGI+', '//cdn.example/a.png']) {
    const { canvas, live } = both({ ...block, src });
    const note = canvas.querySelector(`[data-slot=${REFUSED_SLOT}]`);
    assert.equal(note?.textContent, REFUSED);
    assert.equal(note?.getAttribute('style'), `${FRAME}; aspect-ratio: 16 / 9;`, src);
    const unshown = unshownFrame(block, escapeHtml);
    assert.ok(unshown.includes(shaped), src);
    assert.ok(live.includes(unshown), src);
    // The pixel proof draws the live frame in the canvas frame's place (proof-canvas.mjs).
    assert.equal(canvas.outerHTML.replace(note?.outerHTML ?? '', unshown), live.replace(` ${MARK}`, ''), src);
  }
  const empty = both({ ...block, src: undefined });
  assert.ok(empty.live.includes(`<div role="img" aria-label="A ridge at dusk." ${shaped}>`));
  assert.equal(empty.canvas.outerHTML, empty.live.replace(` ${MARK}`, ''));
  // Without a lock, the frames keep the stylesheet's 2:1 shape, as before.
  assert.ok(unshownFrame(figure, escapeHtml).includes(`style="${FRAME}"`));
  assert.equal(both({ ...figure, src: 'hero.jpg', width: 800, height: 600 }).canvas
    .querySelector(`[data-slot=${REFUSED_SLOT}]`)?.getAttribute('style'), FRAME, 'a size alone is no frame shape');
});

test('a canvas picture that doesn’t load leaves its frame in the box the picture had', () => {
  /** @param {any} block @param {any} [place] */
  const unloaded = (block, place) => {
    const fig = buildFigure(document, block, place);
    document.body.append(fig);
    fig.querySelector('img')?.dispatchEvent(new Event('error'));
    const frame = fig.querySelector(`[data-slot=${UNLOADED_SLOT}]`);
    assert.equal(frame?.textContent, UNLOADED);
    fig.remove();
    return frame?.getAttribute('style');
  };
  assert.equal(unloaded({ ...figure, aspect: '4:3' }), `${FRAME}; aspect-ratio: 4 / 3;`);
  assert.equal(unloaded({ ...figure, aspect: '4:3' }, FOCAL), `${FRAME}; aspect-ratio: 4 / 3;`);
  assert.equal(unloaded({ ...figure, width: 1200, height: 600 }), `${FRAME}; aspect-ratio: 1200 / 600;`);
  assert.equal(unloaded({ ...figure, width: 1200, height: 600 }, FOCAL), `${FRAME}; aspect-ratio: 2 / 1;`);
  assert.equal(unloaded(figure, FOCAL), `${FRAME}; aspect-ratio: 2 / 1;`);
  assert.equal(unloaded(figure), FRAME, 'nothing known: the stylesheet’s frame');
});

/** The starting page with its figure given `extra`. @param {Record<string, unknown>} extra */
function page(extra) {
  const section = createM1Page();
  const at = section.blocks.findIndex((block) => block.id === 'img');
  section.blocks[at] = { ...section.blocks[at], ...extra };
  return section;
}

test('/live: the figure carries its lock and size, and each frame crops at its focal point in the lock’s shape', () => {
  const section = page({ aspect: '1:1', width: 48, height: 48 });
  const html = renderLive({ section, fields: [] }, 'wide', []);
  const img = liveImage(html.slice(html.indexOf('<main')));
  assert.equal(img?.getAttribute('width'), '48');
  assert.equal(img?.getAttribute('height'), '48');
  assert.equal(img?.getAttribute('style'), 'width: 100%; aspect-ratio: 1 / 1; object-fit: cover;');
  const nth = section.blocks.findIndex((block) => block.id === 'img') + 1;
  assert.ok(frameCss(section, 'wide').includes(`:nth-child(${nth}) > figure > img{aspect-ratio: 1 / 1; `
    + 'object-fit: cover; object-position: 50% 40%;}'));
  assert.ok(frameCss(section, 'compact').includes('aspect-ratio: 1 / 1; object-fit: cover; object-position: 50% 50%;'));
  assert.ok(frameCss(createM1Page(), 'wide').includes('aspect-ratio: 2 / 1; object-fit: cover;'), 'M3.3 unchanged');
});

test('site live page: both images carry the lock and size, the frame crop uses the lock, and no source has none', () => {
  const section = page({ src: '/ridge.png', aspect: '4:3', width: 640, height: 480 });
  const html = renderLiveHtml(section);
  const shape = ' width="640" height="480" style="aspect-ratio: 4 / 3; object-fit: cover;"';
  assert.ok(html.includes(`<img data-block="img" src="/ridge.png" alt="A triangle centered on a plain background."${
    shape}>`), 'the drawn image');
  assert.ok(html.includes(`<img class="live-image-size" src="/ridge.png" alt="A triangle centered on a plain `
    + `background." aria-hidden="true"${shape}>`), 'the hidden sizing image');
  const css = renderLiveCss(section, { frame: 'wide' });
  assert.match(css, /img\.live-image-size\) \{ aspect-ratio: 4 \/ 3; object-fit: cover; object-position: 50% 40%; \}/);
  assert.match(renderLiveCss(createM1Page(), { frame: 'wide' }), /\{ aspect-ratio: 2 \/ 1; object-fit: cover; /);
  // No usable address: no image box to keep, and nothing unsafe is written.
  for (const src of [undefined, 'javascript:alert(1)']) {
    const bare = renderLiveHtml(page({ src, aspect: '4:3', width: 640, height: 480 }));
    assert.doesNotMatch(bare, /width="640"|aspect-ratio: 4 \/ 3|javascript:/, String(src));
  }
  const hostile = renderLiveHtml(page({ aspect: '4:3" onload="x', width: '1" onerror="x', height: 2 }));
  assert.doesNotMatch(hostile, /onload|onerror/);
});
