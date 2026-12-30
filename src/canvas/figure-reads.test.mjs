import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  buildFigure, figureBoxStyle, figureCropStyle, figureHtml, figureSizeAttributes, unshownFrame,
} from './figure.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('').window;

/** @param {unknown} text */
const escape = (text) => String(text).replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const plain = { type: 'figure', src: '/a.png', alt: 'A hill.', caption: 'Hill.', aspect: '4:3', width: 8, height: 6 };
const PLAIN_HTML = '<figure><img src="/a.png" alt="A hill." width="8" height="6" '
  + 'style="width: 100%; aspect-ratio: 4 / 3; object-fit: cover;"><figcaption dir="auto">Hill.</figcaption></figure>';
/** @param {unknown} block @param {unknown} [opts] */
const html = (block, opts = { escape }) => figureHtml(/** @type {never} */ (block), /** @type {never} */ (opts));
/** An element as markup, from its tags, attributes and words; an image has no end tag. @param {Element} node
 * @returns {string} */
const markup = (node) => `<${node.localName}${[...node.attributes].map((at) => ` ${at.name}="${at.value}"`).join('')}>`
  + (node.localName === 'img' ? '' : ([...node.children].map(markup).join('') || node.textContent)
    + `</${node.localName}>`);
/** @param {unknown} block @param {unknown} [place] */
const dom = (block, place) => markup(buildFigure(document, /** @type {never} */ (block), /** @type {never} */ (place)));
/** @param {unknown} place @param {unknown} block */
const crop = (place, block) => figureCropStyle(/** @type {never} */ (place), block);
/** @param {unknown} value @returns {Record<string, unknown>} */
const loose = (value) => /** @type {Record<string, unknown>} */ (value);

const SETTERS = ['data', 'source', 'words', 'lock', 'size', 'x', 'y', 'width', 'height'];

test('a key on Object.prototype or Array.prototype, or a setter there, supplies and catches nothing', () => {
  const proto = loose(Object.prototype), arrays = loose(Array.prototype);
  let set = 0;
  const planted = { type: 'figure', src: 'https://planted.test/x.png', alt: 'planted', caption: 'planted',
    aspect: '1:1', width: 9, height: 9, focal: [0.1, 0.1], escape: () => 'planted', mark: 'data-planted',
    child: { src: '/planted.png' }, content: '/planted.png' };
  const setter = { set() { set += 1; }, configurable: true };
  /** @type {string[]} */ const out = [];
  try {
    for (const [key, value] of Object.entries(planted)) proto[key] = value;
    for (const key of SETTERS) Object.defineProperty(arrays, key, setter);
    out[0] = dom({ id: 'x' });
    out[1] = dom({ type: 'figure', src: '/a.png' });
    Object.defineProperty(arrays, '0', setter);
    Object.defineProperty(arrays, '1', setter);
    out[2] = html({ id: 'x' }, { escape });
    out[3] = html({ ...plain, aspect: undefined });
    out[4] = crop({ area: [1, 1, 2, 2] }, plain) + crop([0.3, 0.3], plain)
      + crop({ focal: [, 0.5] }, plain); // eslint-disable-line no-sparse-arrays
    out[5] = `${figureSizeAttributes({ src: '/a.png', width: 8, height: 6 }).length}`;
  } finally {
    for (const key of Object.keys(planted)) delete proto[key];
    for (const key of [...SETTERS, '0', '1']) delete arrays[key];
  }
  equal(out[0], '<figure></figure>', 'an inherited type, source or caption draws nothing');
  equal(out[1], '<figure><img src="/a.png" alt="" style="width: 100%;"></figure>');
  equal(out[2], '<figure></figure>');
  equal(out[3], PLAIN_HTML.replace(' aspect-ratio: 4 / 3; object-fit: cover;', ''));
  equal(out[4], '', 'no inherited focal point, a list is no place and a hole is no coordinate');
  equal(out[5], '2');
  equal(set, 0, 'no setter ran');
});

test('a revoked or throwing proxy, and a list whose keys and length disagree, give no data and throw nothing', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const thrown = new Error('trap');
  const thrower = new Proxy({}, { ownKeys() { throw thrown; } });
  const longer = new Proxy([0.5, 0.5], { ownKeys: () => ['0', '1', '2', 'length'],
    getOwnPropertyDescriptor: (t, key) => key === '2' ? { value: 0.5, writable: true, enumerable: true,
      configurable: true } : Reflect.getOwnPropertyDescriptor(t, key) });
  for (const hostile of [revoked.proxy, thrower]) {
    equal(html(hostile), '<figure></figure>');
    equal(dom(hostile, hostile), '<figure></figure>');
    equal(html({ ...plain, child: hostile, content: hostile }, hostile), PLAIN_HTML.replace(/>Hill\.</, '><')
      .replace(/="[^"]*\.png"|="A hill\."/g, '=""'), 'a hostile escaper or options object writes no words');
    equal(crop({ focal: hostile }, hostile), '');
    equal(crop(hostile, plain), '');
    equal(figureBoxStyle(hostile), '');
    equal(figureSizeAttributes(hostile).length, 0);
    equal(unshownFrame(/** @type {never} */ (hostile), () => { throw thrown; }).includes('trap'), false);
  }
  equal(crop({ focal: longer }, plain), '', 'three items under a length of two is no focal point');
  equal(thrown.message, 'trap', 'the thrown error is untouched');
});
