import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildFigure } from './figure.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document, Event } = new JSDOM('').window;
const PLAIN = 'width: 100%;';

/** @param {object} block @param {object} [place] */
function picture(block, place) {
  const figure = { type: 'figure', alt: 'A hill.', ...block };
  const drawn = buildFigure(document, /** @type {never} */ (figure), /** @type {never} */ (place));
  return /** @type {HTMLImageElement} */ (drawn.querySelector('img'));
}
/** @param {HTMLImageElement} img @param {number} width @param {number} height */
function arrives(img, width, height) {
  Object.defineProperties(img, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  img.dispatchEvent(new Event('load'));
}
const style = (/** @type {Element} */ img) => img.getAttribute('style');

test('a picture drawn again keeps the room it had while it loads', () => {
  const src = '/room.png', first = picture({ src });
  equal(style(first), PLAIN, 'nothing is known the first time');
  equal(style(picture({ src })), PLAIN, 'nor before it has arrived');
  arrives(first, 800, 600);
  equal(style(first), PLAIN, 'the picture on the page is left alone');
  equal(style(picture({ src })), `${PLAIN} aspect-ratio: auto 800 / 600;`);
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
  equal(style(again), `${PLAIN} aspect-ratio: auto 2 / 1;`);
  arrives(again, 300, 400);
  equal(style(picture({ src })), `${PLAIN} aspect-ratio: auto 300 / 400;`);
});
