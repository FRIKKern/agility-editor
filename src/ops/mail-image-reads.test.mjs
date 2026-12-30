import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { mailImage } from './mail-image.js';
import { MailRenderRefusal } from './mail-text.js';

const STYLE = ' style="display: block; max-width: 100%; height: auto;"';
const PAGE = 'https://example.test/news/';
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
