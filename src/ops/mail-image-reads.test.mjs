import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { mailImage } from './mail-image.js';
import { MailRenderRefusal } from './mail-text.js';

const STYLE = ' style="display: block; max-width: 100%; height: auto;"';
const PAGE = 'https://example.test/news/';
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };
/** A row that keeps its notes. @param {unknown} [pageUrl] */
const rowOf = (pageUrl = PAGE) => {
  /** @type {unknown[]} */ const notes = [];
  return { notes, row: { pageUrl, note: (/** @type {unknown} */ reason) => { notes.push(reason); } } };
};

/** Runs `body` with `keys` planted on `proto`, then puts back what they replaced. @param {any} proto
 * @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
  }
}

/** A proxy over `target` that counts every get and descriptor read per key. @param {any} target
 * @param {Map<PropertyKey, number>} counts */
function counted(target, counts) {
  const bump = (/** @type {PropertyKey} */ key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { bump(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('Object.prototype supplies no source, alt, caption words, note or page address', () => {
  const { notes, row } = rowOf();
  /** @type {string[]} */ const html = [];
  planted(Object.prototype, { src: '/media/planted.png', alt: 'Planted', caption: 'Planted caption',
    decorative: true, text: 'Planted words', pageUrl: PAGE, note() { notes.push('planted'); } }, () => {
    html.push(mailImage(/** @type {any} */ ({}), /** @type {any} */ (row)));
    html.push(mailImage({ src: '/media/a.png', caption: { content: 'Own words' } }, /** @type {any} */ (row)));
    html.push(mailImage({ src: 'media/a.png', alt: 'Relative' }, /** @type {any} */ ({ note: row.note })));
  });
  deepEqual(html, ['<p></p>', '<p dir="auto">Own words</p>', `<img src="media/a.png" alt="Relative"${STYLE}>`]);
  deepEqual(notes, ['image-omitted', { kind: 'image-no-alt', label: 'Own words' }]);
});

test('no getter runs on the picture, the row or the caption', () => {
  let ran = 0;
  const getter = { get() { ran += 1; return 'Getter'; }, enumerable: true };
  const { notes, row } = rowOf();
  const media = Object.defineProperties({ src: '/media/a.png' }, { alt: getter, decorative: getter });
  const caption = Object.defineProperty({ content: 'Own words' }, 'text', getter);
  Object.defineProperty(media, 'caption', { value: caption, enumerable: true });
  const line = Object.defineProperty({ note: row.note }, 'pageUrl', getter);
  equal(mailImage(media, /** @type {any} */ (line)), '<p dir="auto">Own words</p>');
  equal(ran, 0);
  deepEqual(notes, [{ kind: 'image-no-alt', label: 'Own words' }]);
});

test('a hostile or revoked picture or row is no data and throws nothing', () => {
  for (const make of [hostile, revoked]) {
    equal(mailImage(/** @type {any} */ (make()), /** @type {any} */ (rowOf().row)), '<p></p>');
    equal(mailImage({ src: '/media/a.png', alt: 'Harbour' }, /** @type {any} */ (make())),
      `<img src="/media/a.png" alt="Harbour"${STYLE}>`);
  }
});

test('a hostile or revoked caption is refused as content, never as the trap’s throw', () => {
  for (const make of [hostile, revoked]) {
    const { notes, row } = rowOf();
    throws(() => mailImage({ src: '/media/a.png', alt: 'Harbour', caption: make() }, row),
      (/** @type {unknown} */ error) => error instanceof MailRenderRefusal);
    throws(() => mailImage({ src: '/media/a.png', caption: { blocks: [{ text: 'A' }, make()] } }, row),
      (/** @type {unknown} */ error) => error instanceof MailRenderRefusal);
    deepEqual(notes, []);
  }
});

test('each object and key is described at most once per call, however it is shared', () => {
  /** @type {Map<PropertyKey, number>} */ const words = new Map(), shell = new Map(), both = new Map();
  const shared = counted({ text: 'A' }, words);
  const caption = counted({ blocks: [shared, shared, { content: shared }] }, shell);
  const { notes, row } = rowOf();
  const media = counted({ src: '/media/a.png', alt: ' ', caption, note: row.note, pageUrl: PAGE }, both);
  equal(mailImage(media, media), '<p dir="auto">A\nA\nA</p>');
  deepEqual(notes, [{ kind: 'image-no-alt', label: 'A\nA\nA' }]);
  for (const counts of [words, shell, both]) {
    for (const [key, count] of counts) ok(count <= 1, `${String(key)} was read ${count} times`);
  }
});

test('a caption inside itself or nested past any real one ends, and replaced built-ins change nothing', () => {
  const { notes, row } = rowOf();
  /** @type {any} */ const loop = { blocks: [{ text: 'Top' }] };
  loop.blocks.push(loop);
  equal(mailImage({ src: '/media/a.png', alt: 'Harbour', caption: loop }, row),
    `<img src="https://example.test/media/a.png" alt="Harbour"${STYLE}><p dir="auto">Top\n</p>`);
  /** @type {any} */ let deep = { text: 'Bottom' };
  for (let i = 0; i < 20000; i += 1) deep = { content: deep };
  throws(() => mailImage({ src: '/media/a.png', alt: 'Harbour', caption: deep }, row),
    (/** @type {unknown} */ error) => error instanceof MailRenderRefusal);
  /** @type {string[]} */ const html = [];
  const fail = () => { throw new Error('replaced'); };
  planted(String.prototype, { trim: () => '' }, () => planted(Map.prototype,
    { get: fail, set: fail, has: fail, delete: fail }, () => {
      html.push(mailImage({ src: '/media/a.png', alt: 'Harbour' }, row));
      html.push(mailImage({ src: 'media/b.png', alt: 'Noted' }, { ...row, pageUrl: 'mailto:a@b.test' }));
    }));
  deepEqual(html, [`<img src="https://example.test/media/a.png" alt="Harbour"${STYLE}>`,
    `<img src="media/b.png" alt="Noted"${STYLE}>`]);
  deepEqual(notes, [{ kind: 'relative-image', href: 'media/b.png', label: 'Noted' }]);
});

test('a revoked function proxy as the row’s note loses the note and throws nothing', () => {
  const { proxy, revoke } = Proxy.revocable(() => {}, {});
  revoke();
  equal(mailImage({ src: '' }, /** @type {any} */ ({ note: proxy })), '<p></p>');
  equal(mailImage({ src: '/media/a.png' }, /** @type {any} */ ({ note: proxy })), '<p></p>');
});

test('Array.prototype fills no hole in a caption list', () => {
  /** @type {string[]} */ const html = [];
  planted(Array.prototype, { 0: 'Planted', 1: { text: 'Planted' } }, () => {
    html.push(mailImage({ caption: Array(1) }, /** @type {any} */ ({})));
    html.push(mailImage({ caption: { blocks: [, { text: 'B' }] } }, /** @type {any} */ ({})));
  });
  deepEqual(html, ['<p dir="auto"></p>', '<p dir="auto">\nB</p>']);
});

test('a chain built from shared links stops at the depth limit however the links are met', () => {
  /** @type {any[]} */ const chain = [{ text: 'Bottom' }];
  for (let i = 0; i < 200000; i += 1) chain.push({ content: chain[i] });
  /** @type {any[]} */ const blocks = [];
  for (let i = 0; i < chain.length; i += 60) blocks.push(chain[i]);
  throws(() => mailImage({ src: '/media/a.png', alt: 'Harbour', caption: { blocks } }, /** @type {any} */ ({})),
    (/** @type {unknown} */ error) => error instanceof MailRenderRefusal);
});
