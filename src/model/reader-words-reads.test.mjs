import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as words from './reader-words.js';

// The tests hand in values no Block type allows, so the module is read untyped.
const { addressLinkName, emptyReaderBlock, firstWords, headingGapWarning, isAction, isHeading, liveReaderBlock,
  noHeadingWarnings, printedAddress, readerSectionTitle, wordsAreAddress } = /** @type {any} */ (words);

const hostile = () => new Proxy([], {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
const heading = () => ({ type: 'heading', heading: 'Hello there' });
/** A two-entry list that reports `key` in place of '1', so the key count stays whole. @param {string} key */
const odd = (key) => new Proxy([heading(), heading()], {
  ownKeys: () => ['0', key, 'length'],
  getOwnPropertyDescriptor: (t, k) => k === key ? { value: heading(), enumerable: true, configurable: true,
    writable: true } : Reflect.getOwnPropertyDescriptor(t, k),
});

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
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
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
}

test('an inherited, getter or hidden type, heading or title counts for nothing, and no getter runs', () => {
  let ran = 0;
  const getter = (/** @type {string} */ key) => Object.defineProperty({}, key,
    { get() { ran += 1; return 'heading'; }, enumerable: true });
  equal(isHeading(Object.create({ type: 'heading' })), false);
  equal(isHeading(getter('type')), false);
  equal(isHeading(getter('heading')), false);
  equal(isHeading(Object.defineProperty({}, 'type', { value: 'heading' })), false);
  equal(isAction(Object.create({ type: 'link' })), false);
  equal(isAction(getter('type')), false);
  equal(readerSectionTitle(Object.create({ title: 'Inherited' })), '');
  equal(readerSectionTitle(getter('title')), '');
  equal(ran, 0);
  equal(isHeading(heading()), true);
  equal(isAction({ type: 'link' }), true);
  equal(readerSectionTitle({ heading: 'Own' }), 'Own');
});

test('Object.prototype supplies no type, title or gap message', () => {
  const block = { type: 'paragraph', text: 'Hello' };
  planted(Object.prototype, { type: 'heading', title: 'Polluted', message: 'A gap' }, () => {
    equal(isHeading({}), false);
    equal(isAction({}), false);
    equal(readerSectionTitle({}), '');
    equal(liveReaderBlock(block)?.text, 'Hello');
  });
});

test('replaced Array members change no answer', () => {
  // canvasLabel, cleanWords and the other imported helpers still call live members, so they are kept out of reach.
  const blocks = [heading(), { type: 'paragraph', text: 'Body' }];
  planted(Array.prototype, { includes: () => false, find: () => undefined, some: () => true, filter: () => [],
    map: () => [] }, () => {
    equal(isAction({ type: 'button' }), true);
    deepEqual(noHeadingWarnings(blocks, undefined), []);
    equal(emptyReaderBlock({ type: 'paragraph', text: '' }), true);
    equal(emptyReaderBlock({ type: 'paragraph', text: 'Words' }), false);
  });
});

test('replaced String and URL members change no address and no warning', () => {
  const gap = headingGapWarning('intro', [{ name: 'title' }], 'jump from level 1 to level 3');
  planted(String.prototype, { trim: () => 'X', replace: () => 'X', toLowerCase: () => 'X', startsWith: () => false,
    toUpperCase: () => 'X', slice: () => 'X' }, () => {
    equal(wordsAreAddress('example.test', 'HTTPS://www.example.test/'), true);
    equal(wordsAreAddress('example.test', 'https://example.test/docs'), false);
    equal(printedAddress('Call us', 'TEL:+4700000000', undefined), '+4700000000');
    equal(printedAddress('Top', '#top', undefined), '');
    equal(addressLinkName({}, 'https://example.test', 'https://example.test/'), 'example.test');
    equal(headingGapWarning('intro', [{ name: 'title' }], 'jump from level 1 to level 3'), gap);
  });
  planted(URL, { canParse: () => false }, () => {
    planted(URL.prototype, { href: 'X' }, () => {
      equal(printedAddress('About', '/about', 'https://example.test/docs/'), 'https://example.test/about');
    });
  });
  equal(gap, 'A heading is filled from “intro”, which the document no longer has. '
    + 'Readers’ headings jump from level 1 to level 3. Give it a fallback.');
});

test('a hostile, revoked or broken list reads as no blocks and throws nothing', () => {
  for (const list of [hostile(), revoked(), odd('01'), odd('-0'), odd('0.5'), odd('-1'), odd('extra'),
    [, heading()], Object.defineProperty([heading()], 0, { enumerable: false }),
    Object.defineProperty([], 0, { get: heading, enumerable: true, configurable: true })]) {
    equal(firstWords(list), '');
    deepEqual(noHeadingWarnings(list, undefined), []);
  }
  equal(isHeading(revoked()), false);
  equal(isAction(hostile()), false);
  equal(readerSectionTitle(revoked()), '');
  equal(firstWords(new Proxy([heading()], {})), 'Hello there');
  equal(firstWords(odd('1')), 'Hello there');
});

test('a negative key beside a hole does not make the list whole', () => {
  const list = /** @type {any} */ ([, heading()]);
  list[-1] = {};
  equal(firstWords(list), '');
  deepEqual(noHeadingWarnings(list, undefined), []);
});

test('helpers get an own-data copy: no getter runs and a revoked block throws nothing', () => {
  let ran = 0;
  const count = () => { ran += 1; return 'Hello'; };
  const getter = Object.defineProperty({ type: 'heading' }, 'heading', { get: count, enumerable: true });
  equal(isHeading(getter), true);
  equal(emptyReaderBlock(getter), true);
  const cards = { type: 'cards', items: Object.defineProperty([], 0, { get: count, enumerable: true }) };
  equal(emptyReaderBlock(cards), true);
  equal(ran, 0);
  equal(firstWords([revoked(), heading()]), 'Hello there');
  equal(liveReaderBlock(revoked()), undefined);
  equal(emptyReaderBlock(revoked()), false);
  equal(emptyReaderBlock({ type: 'list', items: [, 'Hello'] }), true);
  equal(emptyReaderBlock({ type: 'list', items: ['Hello'] }), false);
});

test('a shared block is read once per use and a cycle reads as nothing', () => {
  const shared = heading(), loop = /** @type {any} */ ({ type: 'paragraph', text: 'Loop' });
  loop.self = loop;
  equal(firstWords([shared, shared]), 'Hello there');
  equal(liveReaderBlock(loop)?.text, 'Loop');
  equal(liveReaderBlock(loop)?.self, undefined);
});

test('an empty address never reads an index from String.prototype', () => {
  let ran = 0;
  const before = Object.getOwnPropertyDescriptor(String.prototype, '-1');
  try {
    Object.defineProperty(String.prototype, '-1', { get() { ran += 1; return '/'; }, configurable: true });
    equal(wordsAreAddress('', 'tel:'), true);
    equal(printedAddress('Call', 'tel:', undefined), '');
  } finally {
    Reflect.deleteProperty(String.prototype, '-1');
    if (before) Object.defineProperty(String.prototype, '-1', before);
  }
  equal(ran, 0);
  equal(Object.getOwnPropertyDescriptor(String.prototype, '-1'), undefined);
});
