import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildFigure, figureHtml, REFUSED, UNSHOWN } from '../src/canvas/figure.js';
import { displayBlock } from '../src/model/bound-display.js';
import { escapeHtml } from './lib/barkui-serve.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;
const MARK = 'data-block="img"';
const FRAME_STYLE = 'style="box-sizing: border-box; padding: var(--agility-unit); text-align: center"';
const ALT = 'A triangle centered on a plain background.', CAPTION = 'A study in simple shapes.';
const EMPTY_FRAME = `<div role="img" aria-label="${ALT}" ${FRAME_STYLE}>${ALT}</div>`;
const figure = { id: 'img', type: 'figure', label: 'Figure', src: '/favicon.svg', alt: ALT, caption: CAPTION };

/** The figure as the live page writes it, and as the canvas draws it, from the same shown block. */
function both(/** @type {any} */ block) {
  const shown = displayBlock(block);
  const live = figureHtml(shown, { mark: MARK, escape: escapeHtml });
  return { live, canvas: buildFigure(document, shown, { area: [1, 1, 2, 2], focal: [0.5, 0.4] }).outerHTML };
}

/** Compare markup without the live marker and the crop applied by its stylesheet. */
const drawn = (/** @type {string} */ html) => html.replace(` ${MARK}`, '')
  .replace(/ aspect-ratio: 2 \/ 1; object-fit: cover; object-position: [\d.% ]+;/, '');
const IMAGE = 'style="width: 100%;"';

test('a figure with a source writes an image, and one without a source writes a named frame', () => {
  equal(both(figure).live, `<figure><img ${MARK} src="/favicon.svg" alt="${ALT}" ${IMAGE}>`
    + `<figcaption dir="auto">${CAPTION}</figcaption></figure>`);
  equal(both({ ...figure, src: undefined }).live,
    `<figure ${MARK}>${EMPTY_FRAME}<figcaption dir="auto">${CAPTION}</figcaption></figure>`);
  equal(both({ ...figure, src: undefined, caption: undefined }).live,
    `<figure ${MARK}>${EMPTY_FRAME}<figcaption dir="auto">Figure</figcaption></figure>`);
  equal(both({ ...figure, binding: { field: 'hero', fallback: '/favicon.svg' } }).live, both(figure).live);
  for (const slots of [{ child: { src: figure.src } }, { content: { src: figure.src } }, { content: figure.src }]) {
    equal(both({ ...figure, src: '', ...slots }).live, both(figure).live);
    equal(both({ ...figure, src: '', ...slots }).canvas, both(figure).canvas);
  }
});

test('a bound figure with no value writes an empty frame named by its placeholder, then its own caption', () => {
  const words = '[hero: no value yet]';
  equal(both({ ...figure, binding: { field: 'hero' } }).live, `<figure ${MARK}>`
    + `<div role="img" aria-label="${words}" ${FRAME_STYLE}>${words}</div>`
    + `<figcaption dir="auto">${CAPTION}</figcaption></figure>`);
});

test('the canvas and the live page draw every figure alike', () => {
  for (const block of [figure, { ...figure, src: undefined }, { ...figure, src: undefined, caption: undefined },
    { ...figure, binding: { field: 'hero' } }, { ...figure, caption: undefined, binding: { field: 'hero' } },
    { ...figure, alt: 'Fish & chips', binding: { field: 'hero', fallback: '/favicon.svg' } },
    { ...figure, label: undefined, caption: undefined }, { ...figure, id: 'fig2', label: undefined, caption: undefined,
      binding: { field: 'hero' } }]) {
    const { live, canvas } = both(block);
    equal(drawn(canvas), drawn(live));
  }
});

test('a source the page refuses: both draw a frame in the image slot, the canvas says why, the live page that the '
  + 'picture can’t be shown with its alt text, then the caption', () => {
  const note = `<div role="img" aria-label="${REFUSED}" ${FRAME_STYLE} data-slot="agility-refused-image">`
    + `<span style="max-inline-size: 48ch; overflow-wrap: anywhere;">${REFUSED}</span></div>`;
  const unshown = `<div role="img" aria-label="${UNSHOWN} ${ALT}" ${FRAME_STYLE}><span>${UNSHOWN} `
    + `<span style="display: block">${ALT}</span></span></div>`;
  for (const src of ['hero.jpg', ' favicon.svg ', 'data:image/svg+xml;base64,PHN2Zy8+', '//cdn.example/a.png',
    'javascript:alert(1)']) {
    const { live, canvas } = both({ ...figure, src });
    equal(live, `<figure ${MARK}>${unshown}<figcaption dir="auto">${CAPTION}</figcaption></figure>`, src);
    equal(drawn(canvas), `<figure>${note}<figcaption dir="auto">${CAPTION}</figcaption></figure>`, src);
    equal(drawn(canvas).replace(note, unshown), drawn(live), 'with the live words the two draw alike');
  }
  equal(both({ ...figure, src: 'javascript:x', caption: undefined, label: undefined }).live,
    `<figure ${MARK}>${unshown}</figure>`, 'no caption: the frame alone, never an empty figure');
  const bare = `<div role="img" aria-label="${UNSHOWN}" ${FRAME_STYLE}>${UNSHOWN}</div>`;
  for (const alt of [undefined, '', '  ']) {
    equal(both({ ...figure, src: 'javascript:x', alt }).live, `<figure ${MARK}>${bare}<figcaption dir="auto">${CAPTION}`
      + '</figcaption></figure>', `no alt text (${JSON.stringify(alt)}): the words alone, no empty line`);
  }
  equal(both({ ...figure, src: 'javascript:x', alt: ' Fish & <chips> ' }).live, `<figure ${MARK}><div role="img" `
    + `aria-label="${UNSHOWN} Fish &amp; &lt;chips&gt;" ${FRAME_STYLE}><span>${UNSHOWN} <span style="display: block">`
    + `Fish &amp; &lt;chips&gt;</span></span></div><figcaption dir="auto">${CAPTION}</figcaption></figure>`,
  'the alt text, escaped');
  for (const src of [undefined, '', '  ']) equal(both({ ...figure, src }).canvas.includes(REFUSED), false, 'no source');
  equal(both({ ...figure, binding: { field: 'hero' } }).canvas.includes(REFUSED), false, 'a bound frame: no note');
  equal(both({ ...figure, binding: { field: 'hero', fallback: 'hero.jpg' } }).canvas.includes(REFUSED), true,
    'a bound value the page refuses is noted too');
});

test('a figure with no caption words draws no caption on the canvas or the live page, never its id', () => {
  const bare = { ...figure, id: 'fig2', label: undefined, caption: undefined };
  for (const block of [bare, { ...bare, src: undefined }, { ...bare, type: 'image' }]) {
    const { live, canvas } = both(block);
    equal(live.includes('figcaption'), false);
    equal(canvas.includes('figcaption'), false);
    equal(`${live}${canvas}`.replace(/data-block="img"/g, '').includes('fig2'), false);
  }
  equal(both({ ...bare, src: undefined }).live, `<figure ${MARK}>${EMPTY_FRAME}</figure>`);
  // A name the author gave still captions it, as before: label, then title, then name.
  equal(both({ ...bare, title: 'Shapes', name: 'Layer' }).live
    .includes('<figcaption dir="auto">Shapes</figcaption>'), true);
  equal(both({ ...bare, name: 'Layer' }).live.includes('<figcaption dir="auto">Layer</figcaption>'), true);
});

test('a bound figure with no caption keeps its placeholder frame and draws no caption', () => {
  const words = '[hero: no value yet]';
  const { live, canvas } = both({ ...figure, id: 'fig2', label: undefined, caption: undefined,
    binding: { field: 'hero' } });
  equal(live, `<figure ${MARK}><div role="img" aria-label="${words}" ${FRAME_STYLE}>${words}</div></figure>`);
  equal(drawn(canvas), drawn(live));
});

test('caption edges keep the same canvas and live markup', () => {
  const bare = { ...figure, label: undefined, caption: undefined, src: undefined };
  const cases = [
    [{ ...bare, slots: { title: 'Slot title' } }, ''],
    [{ ...bare, text: '', label: 'A label' }, ''],
    [{ ...bare, caption: '', label: 'A label' }, ''],
    [{ ...bare, label: '\u200b' }, ''],
    [{ ...bare, label: '\u200b', title: 'A title' }, '<figcaption dir="auto">A title</figcaption>'],
  ];
  for (const [block, foot] of cases) {
    const { canvas, live } = both(block);
    // With no source, the figure draws its named frame (#329) above whatever caption the edge case gives.
    equal(live, `<figure ${MARK}>${EMPTY_FRAME}${foot}</figure>`);
    equal(canvas, drawn(live));
  }
});
