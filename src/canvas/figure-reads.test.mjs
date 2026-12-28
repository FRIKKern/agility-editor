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
const PLACE = { focal: [0.25, 0.75] };
const CROP = 'aspect-ratio: 4 / 3; object-fit: cover; object-position: 25% 75%;';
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

/** A proxy over `target` that counts each trap by key under `tag`. @param {object} target
 * @param {Map<string, number>} reads @param {string} tag */
function counted(target, reads, tag) {
  /** @param {string} name @param {PropertyKey} key */
  const tick = (name, key) => reads.set(`${tag} ${name}:${String(key)}`,
    (reads.get(`${tag} ${name}:${String(key)}`) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
    ownKeys(t) { tick('keys', ''); return Reflect.ownKeys(t); },
  });
}

test('each block, place and options field is described once per call, and nothing is got', () => {
  /** @type {((b: unknown, p: unknown, o: Record<string, unknown>) => unknown)[]} */
  const draws = [(b, p, o) => html(b, o), (b, p) => crop(p, b), (b, p) => dom(b, p), (b) => figureBoxStyle(b),
    (b) => figureSizeAttributes(b),
    (b, p, o) => unshownFrame(/** @type {never} */ (b), /** @type {never} */ (o.escape))];
  for (let at = 0; at < draws.length; at++) {
    /** @type {Map<string, number>} */ const reads = new Map();
    const child = counted({ src: '', alt: 'x', width: 1 }, reads, 'child');
    const focal = counted([0.25, 0.75], reads, 'focal');
    const block = counted({ ...plain, child, content: counted({ src: '' }, reads, 'content') }, reads, 'block');
    draws[at](block, counted({ focal }, reads, 'place'), at === 5 ? { escape } : counted({ escape }, reads, 'opts'));
    for (const [key, count] of reads) {
      equal(key.includes(' get:'), false, `draw ${at}: ${key} is got`);
      equal(count, 1, `draw ${at}: ${key} once`);
    }
    equal(reads.get('block describe:src'), 1, `draw ${at} reads the block`);
    if (at === 1 || at === 2) equal(reads.get('focal describe:length'), 1, `draw ${at}: the focal length once`);
  }
});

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

test('a getter on the block, its child, the place, the focal point or the options never runs', () => {
  let runs = 0;
  const got = (/** @type {object} */ target, /** @type {string} */ key) => Object.defineProperty(target, key,
    { get() { runs += 1; return 'https://got.test/x.png'; }, enumerable: true });
  const focal = [0.5];
  Object.defineProperty(focal, 1, { get() { runs += 1; return 0.5; }, enumerable: true });
  equal(html(got({ type: 'figure', alt: 'Own.', child: got({}, 'src') }, 'src'), got({ escape }, 'mark')),
    '<figure><div role="img" aria-label="Own." style="box-sizing: border-box; padding: var(--agility-unit); '
    + 'text-align: center">Own.</div></figure>');
  equal(dom(got({ type: 'figure' }, 'caption')).includes('figcaption'), false);
  equal(crop(got({}, 'focal'), plain), '');
  equal(crop({ focal }, plain), '');
  equal(html(plain, { get escape() { runs += 1; return escape; } }), '<figure><img src="" alt="" width="8" '
    + 'height="6" style="width: 100%; aspect-ratio: 4 / 3; object-fit: cover;">'
    + '<figcaption dir="auto"></figcaption></figure>',
  'an escaper behind a getter writes no words');
  equal(runs, 0);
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

test('built-ins replaced after load change nothing the figure draws', () => {
  /** @type {[object, string | symbol, PropertyDescriptor | undefined][]} */ const saved = [];
  const describe = Object.getOwnPropertyDescriptor, restore = Object.defineProperty;
  const swap = (/** @type {object} */ owner, /** @type {string | symbol} */ key, /** @type {unknown} */ value) => {
    saved[saved.length] = [owner, key, describe(owner, key)];
    restore(owner, key, { value, writable: true, configurable: true });
  };
  const boom = () => { throw new Error('live built-in'); };
  const image = { type: 'image', src: 'x.png', alt: ' Hill ' };
  const before = [html(plain), crop(PLACE, plain), html(image), dom(plain, PLACE)];
  /** @type {string[]} */ const after = [];
  try {
    for (const key of ['map', 'join', 'find', 'push', 'some', 'every', 'filter']) swap(Array.prototype, key, boom);
    for (const key of ['trim', 'toString']) swap(String.prototype, key, boom);
    for (const key of ['assign', 'getOwnPropertyDescriptor', 'hasOwn', 'keys', 'entries', 'create', 'freeze']) {
      swap(Object, key, boom);
    }
    swap(Array, 'isArray', boom);
    swap(Math, 'max', boom);
    swap(Math, 'min', boom);
    swap(Number, 'isFinite', boom);
    swap(Number, 'isSafeInteger', boom);
    swap(Number.prototype, 'toPrecision', boom);
    swap(Reflect, 'getOwnPropertyDescriptor', boom);
    swap(Reflect, 'ownKeys', boom);
    swap(globalThis, 'Boolean', boom);
    swap(Array.prototype, Symbol.iterator, boom);
    after[0] = html(plain);
    after[1] = crop(PLACE, plain);
    after[2] = html(image);
  } catch {
    after[0] = 'threw';
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) {
      const owner = saved[i][0], key = saved[i][1], entry = saved[i][2];
      if (entry) restore(owner, key, entry);
      else Reflect.deleteProperty(owner, key);
    }
  }
  equal(after[0], before[0]);
  equal(after[1], before[1]);
  equal(after[2], before[2]);
  equal(before[1], CROP);
  equal(before[2], '<figure><div role="img" aria-label="This picture can’t be shown. Hill" style="box-sizing: '
    + 'border-box; padding: var(--agility-unit); text-align: center"><span>This picture can’t be shown. <span '
    + 'style="display: block">Hill</span></span></div></figure>');
  equal(before[3], PLAIN_HTML.replace('6" style="width: 100%; aspect-ratio: 4 / 3; object-fit: cover;"',
    `6" style="width: 100%; ${CROP}"`));
});
