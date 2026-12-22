import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildFigure } from './figure.js';
import { renderCanvas } from './grid.js';
import { keepRoom, MOST } from './picture-room.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document, Event } = new JSDOM('').window;
const PLAIN = 'width: 100%;';
const ratio = (/** @type {string} */ shape) => `${PLAIN} aspect-ratio: auto ${shape};`;

/** The picture as the editor has just drawn it. @param {object} block @param {object} [place]
 * @param {Document} [page] */
function picture(block, place, page = document) {
  const canvas = page.createElement('div'), figure = { type: 'figure', alt: 'A hill.', ...block };
  canvas.append(buildFigure(page, /** @type {never} */ (figure), /** @type {never} */ (place)));
  keepRoom(canvas);
  return /** @type {HTMLImageElement} */ (canvas.querySelector('img'));
}
/** @param {HTMLImageElement} img @param {number} width @param {number} height */
function arrives(img, width, height) {
  Object.defineProperties(img, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  img.dispatchEvent(new Event('load'));
}
const style = (/** @type {Element} */ img) => img.getAttribute('style');

test('a picture drawn again keeps the room it had, until it is there', () => {
  const src = '/room.png', first = picture({ src });
  equal(style(first), PLAIN, 'nothing is known the first time');
  equal(style(picture({ src })), PLAIN, 'nor before it has arrived');
  arrives(first, 800, 600);
  equal(style(first), PLAIN, 'the picture on the page is left alone');
  const again = picture({ src });
  equal(style(again), ratio('800 / 600'));
  arrives(again, 800, 600);
  equal(style(again), PLAIN, 'it has its own shape now');
  equal(style(picture({ src: '/other.png' })), PLAIN, 'another picture has its own shape');
});

test('a crop, a shape lock and a stored size keep the room by themselves', () => {
  const src = '/cropped.png';
  arrives(picture({ src }), 800, 600);
  equal(style(picture({ src, width: 8, height: 6 })), PLAIN);
  equal(style(picture({ src, aspect: '4:3' })), `${PLAIN} aspect-ratio: 4 / 3; object-fit: cover;`);
  equal(style(picture({ src }, { focal: [0.5, 0.5] }))?.includes('auto'), false);
});

test('a picture that failed keeps the room of its frame, and its own once it arrives', () => {
  const src = '/late.png';
  picture({ src }).dispatchEvent(new Event('error'));
  const again = picture({ src });
  equal(style(again), ratio('2 / 1'));
  again.dispatchEvent(new Event('error'));
  equal(style(again)?.includes('aspect-ratio'), false, 'nothing is left on a picture that failed');
  arrives(picture({ src }), 300, 400);
  equal(style(picture({ src })), ratio('300 / 400'));
});

test('a new picture at the same address takes over the room', () => {
  const src = '/same.png';
  arrives(picture({ src }), 800, 600);
  arrives(picture({ src }), 300, 900);
  equal(style(picture({ src })), ratio('300 / 900'));
});

test('two long pictures kept in the page are told apart', () => {
  const data = (/** @type {string} */ end) => `data:image/png;base64,${'A'.repeat(4000)}${end}`;
  arrives(picture({ src: data('B') }), 40, 30);
  arrives(picture({ src: data('C') }), 10, 90);
  equal(style(picture({ src: data('B') })), ratio('40 / 30'));
  equal(style(picture({ src: data('C') })), ratio('10 / 90'));
  equal(style(picture({ src: data('D') })), PLAIN);
});

test('only so many pictures are remembered', () => {
  const page = new JSDOM('').window.document;
  const draw = (/** @type {number} */ i) => picture({ src: `/many-${i}.png` }, undefined, page);
  for (let i = 0; i < MOST; i++) arrives(draw(i), 4, 3);
  equal(style(draw(0)), ratio('4 / 3'));
  arrives(draw(0), 4, 3);
  equal(style(draw(1)), ratio('4 / 3'), 'one it knows already takes no more room');
  arrives(draw(MOST), 4, 3);
  equal(style(draw(MOST)), ratio('4 / 3'));
  equal(style(draw(0)), PLAIN, 'the ones before are forgotten');
});

test('what Check page and others draw is the same, whatever the editor remembers', () => {
  const section = /** @type {any} */ ({ type: 'section', id: 's', blocks: ['/there.png', '/gone.png'].map((src, i) =>
    ({ id: `b${i}`, type: 'figure', src, alt: '' })), layout: { mode: 'place', relations: [],
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 12, ref: true, places: {
      b0: { area: [1, 1, 2, 13] }, b1: { area: [2, 1, 3, 13] } } } } } });
  const draw = () => {
    const canvas = document.createElement('div');
    renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
    return canvas.innerHTML;
  };
  const before = draw();
  arrives(picture({ src: '/there.png' }), 800, 600);
  picture({ src: '/gone.png' }).dispatchEvent(new Event('error'));
  equal(style(picture({ src: '/gone.png' })), ratio('2 / 1'), 'the editor remembers it');
  equal(draw() === before, true);
});
