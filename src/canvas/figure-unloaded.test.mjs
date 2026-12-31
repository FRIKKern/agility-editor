import { equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildFigure, REFUSED, UNLOADED, UNLOADED_SLOT } from './figure.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document, Event } = new JSDOM('<!doctype html>').window;
const figure = { id: 'img', type: 'figure', src: '/media/missing.png', alt: 'A triangle.', caption: 'Shapes.' };

test('a picture that doesn’t load says so on the canvas, and what to do, in place of a broken-image icon', () => {
  const fig = buildFigure(document, figure, undefined);
  document.body.append(fig);
  const img = /** @type {HTMLImageElement} */ (fig.querySelector('img'));
  equal(fig.querySelector('[role=img]'), null, 'nothing is said while it may still load');
  img.dispatchEvent(new Event('error'));
  img.dispatchEvent(new Event('error'));
  const frames = fig.querySelectorAll(`[data-slot=${UNLOADED_SLOT}]`);
  equal(frames.length, 1, 'one frame, however often it fails');
  equal(frames[0].getAttribute('role'), 'img');
  equal(frames[0].getAttribute('aria-label'), UNLOADED);
  equal(frames[0].textContent, UNLOADED);
  equal(img.style.display, 'none', 'the broken-image icon is gone');
  equal(img.getAttribute('src'), figure.src, 'the image keeps its address and alt text');
  equal(img.alt, figure.alt);
  equal(img.nextElementSibling, frames[0], 'the frame takes the image’s place, before the caption');
  equal(fig.lastElementChild?.localName, 'figcaption');
  match(UNLOADED, /Image URL/, 'it names the field that fixes it');
});

test('an address the page refuses is said in plain words that name the field and the fix', () => {
  const words = buildFigure(document, { ...figure, src: 'hero.jpg' }, undefined).textContent ?? '';
  equal(words.startsWith(REFUSED), true);
  match(REFUSED, /Image URL/);
  for (const jargon of [/base64/i, /data URL/i, /#fragment/, /\/path/, /HTTP\(S\)/]) {
    equal(jargon.test(REFUSED), false, `no ${jargon}`);
  }
});
