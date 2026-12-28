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

test('helpers get an own-data copy: no getter runs, a block not read whole is not empty, a revoked one throws nothing',
  () => {
  let ran = 0;
  const count = () => { ran += 1; return 'Hello'; };
  const getter = Object.defineProperty({ type: 'heading' }, 'heading', { get: count, enumerable: true });
  equal(isHeading(getter), true);
  // Kept, as before, so the Email and Terminal readers refuse it and say why.
  equal(emptyReaderBlock(getter), false);
  const cards = { type: 'cards', items: Object.defineProperty([], 0, { get: count, enumerable: true }) };
  equal(emptyReaderBlock(cards), false);
  equal(ran, 0);
  equal(firstWords([revoked(), heading()]), 'Hello there');
  equal(liveReaderBlock(revoked()), undefined);
  equal(emptyReaderBlock(revoked()), false);
  equal(emptyReaderBlock({ type: 'list', items: [, 'Hello'] }), false);
  equal(emptyReaderBlock({ type: 'list', items: [] }), true);
  equal(emptyReaderBlock({ type: 'list', items: ['Hello'] }), false);
});

test('a shared block is read once per use and a cycle keeps its shape, so the page cuts it by depth', () => {
  const shared = heading(), loop = /** @type {any} */ ({ type: 'paragraph', text: 'Loop' });
  loop.self = loop;
  equal(firstWords([shared, shared]), 'Hello there');
  const out = liveReaderBlock(loop);
  equal(out?.text, 'Loop');
  equal(out.self.text, 'Loop');
  equal(out.self.self, out.self);
  equal(Object.getPrototypeOf(out.self), null);
});

test('depth, a diamond graph, a huge sparse length and a wide list stay within one bounded read', () => {
  const deep = /** @type {any} */ ({ type: 'paragraph', text: 'Deep' });
  let at = deep;
  for (let i = 0; i < 5000; i += 1) at = at.child = {};
  equal(liveReaderBlock(deep)?.text, 'Deep');
  equal(emptyReaderBlock(deep), false);
  let dag = /** @type {any} */ (heading());
  for (let i = 0; i < 60; i += 1) dag = { type: 'heading', heading: 'Hello there', a: dag, b: dag };
  equal(firstWords([dag, dag]), 'Hello there');
  equal(isHeading(dag), true);
  const sparse = [heading()];
  sparse.length = 2 ** 32 - 1;
  equal(firstWords(sparse), '');
  deepEqual(noHeadingWarnings(sparse, undefined), []);
  equal(firstWords(Array(1000).fill(heading())), 'Hello there');
  equal(firstWords(Array(2 ** 20).fill(heading())), '');
});

test('a host without URL, like the embed check\'s vm, loads the module and prints a site path as written', async () => {
  const url = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(globalThis, 'URL'));
  Reflect.deleteProperty(globalThis, 'URL');
  try {
    // @ts-expect-error: the query gives a second instance of the module, which tsc does not resolve.
    /** @type {any} */ const bare = await import('./reader-words.js?no-url');
    equal(bare.printedAddress('About', '/about', 'https://example.test/docs/'), '/about');
    equal(bare.printedAddress('Mail', 'mailto:a@example.test', undefined), 'a@example.test');
  } finally {
    Object.defineProperty(globalThis, 'URL', url);
  }
  equal(printedAddress('About', '/about', 'https://example.test/docs/'), 'https://example.test/about');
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

test('an action with a heading reads as an action, even when its copy spends most of the budget', () => {
  const big = { type: 'action', heading: 'Hi', data: Array(600_000).fill(0) };
  equal(isAction(big), true);
  equal(isHeading(big), false);
});

test('blocks sharing one big part are copied once per check, not once per block', () => {
  const shared = { type: 'heading', heading: '', payload: Array(100_000).fill(0) };
  const start = performance.now();
  deepEqual(noHeadingWarnings(Array(50_000).fill(shared)), []);
  const ms = performance.now() - start;
  equal(ms < 3_000, true, `${Math.round(ms)} ms`);
});

test('print folds the host only and keeps path, query, fragment and mailbox spelling', () => {
  for (const tail of ['/ABC', '?key=ABC', '#Section', '/%Af', '/a@ABC']) {
    const href = 'https://example.org:8443' + tail.toLowerCase();
    equal(printedAddress('example.org:8443' + tail, href), href, tail);
    equal(printedAddress('  WWW.EXAMPLE.ORG:8443' + tail.toLowerCase() + '  ', href), '');
  }
  equal(printedAddress('/ABC', '/abc', 'https://example.org/'), 'https://example.org/abc');
  equal(printedAddress('BÜCHER.test', 'HTTPS://www.bücher.test/'), '');
  equal(printedAddress('example.org/ABC', 'https://EXAMPLE.org/ABC/'), '');
  equal(printedAddress('Desk@example.org', 'mailto:desk@example.org'), 'desk@example.org');
  equal(printedAddress('desk@EXAMPLE.org', 'MAILTO:desk@example.org'), '');
  equal(printedAddress('desk@example.org', 'mailto:www.desk@example.org'), 'www.desk@example.org');
  const list = 'a@example.org,Desk@example.org?subject=Visit';
  equal(printedAddress('a@EXAMPLE.ORG,Desk@example.org?subject=Visit', 'mailto:' + list), '');
  equal(printedAddress(list.toLowerCase(), 'mailto:' + list), list);
  equal(printedAddress('desk@example.org?subject=Hi', 'mailto:desk@example.org?subject=hi'),
    'desk@example.org?subject=hi');
  equal(printedAddress('+123', 'TEL:+123'), '');
  equal(printedAddress('Call', 'tel:+123'), '+123');
  equal(printedAddress('Top', '#top'), '');
  equal(printedAddress('Go', revoked()), '');
  equal(printedAddress('Go', 'https://[bad'), 'https://[bad');
});
