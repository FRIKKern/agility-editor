// The inbox reads its mail, chunks, nodes, contents, copy and context as own data with built-ins taken at load: no
// prototype supplies a field or fills a hole, no getter or proxy get trap runs, a trap that throws leaves a fresh
// TypeError, and a built-in changed after load changes nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutPreview, planInbox, startsAsTemplate } from './mail-inbox.js';

/** Runs `read` with `values` planted on `proto`, then puts back what was there, Array.prototype.length too.
 * @template T @param {object} proto @param {Record<PropertyKey, unknown>} values @param {() => T} read @returns {T} */
function planted(proto, values, read) {
  const keys = Reflect.ownKeys(values);
  const saved = keys.map((key) => Reflect.getOwnPropertyDescriptor(proto, key));
  const length = Array.prototype.length;
  try {
    for (let i = 0; i < keys.length; i++) {
      Reflect.defineProperty(proto, keys[i], { value: values[keys[i]], writable: true, configurable: true });
    }
    return read();
  } finally {
    for (let i = 0; i < keys.length; i++) {
      if (saved[i]) Reflect.defineProperty(proto, keys[i], saved[i]);
      else Reflect.deleteProperty(proto, keys[i]);
    }
    Array.prototype.length = length;
  }
}

/** @returns {any} */
const node = (id, sourceType, content) => ({ id, sourceType, content });
const title = () => node('title', 'heading', { heading: 'The Allotment Letter', level: 1 });
const lead = () => node('lead', 'paragraph', { text: 'Seed swaps are on Saturday.' });
const top = () => node('top', 'action', { label: 'Back to the top', href: '#news' });
/** @returns {any} */
const mailOf = (nodes = [title(), lead(), top()]) => ({ id: 'news', chunks: [{ nodes }] });
const words = (text) => ({ text, source: 'body' });
/** @returns {any} */
const inboxOf = (mail = mailOf()) => ({ mail, subject: { text: 'The Allotment Letter', source: 'heading' },
  preheader: words('Seed swaps are on Saturday.') });
const body = (envelope) => envelope.multipart.plainText.body;
/** A fresh TypeError from the inbox, never what a getter or trap threw. @param {() => unknown} run */
const refused = (run) =>
  assert.throws(run, (error) => error instanceof TypeError && /^mail inbox: /.test(error.message));

test('a built-in changed after load changes no cut', () => {
  const sentence = 'Seed swaps are on Saturday at the shed. ';
  const long = sentence.repeat(5).trim(), wordy = 'compost '.repeat(30).trim(), solid = 'x'.repeat(200);
  const want = [cutPreview(long), cutPreview(wordy), cutPreview(solid)];
  const steps = Object.getPrototypeOf(new Intl.Segmenter().segment('')[Symbol.iterator]());
  const broken = () => { throw new Error('tampered'); };
  for (const [proto, key] of [[String.prototype, 'trimEnd'], [String.prototype, 'trim'], [String.prototype, 'slice'],
    [String.prototype, 'replace'], [Array.prototype, 'map'], [Array.prototype, 'join'], [Array.prototype, 'slice'],
    [steps, 'next'], [Intl.Segmenter.prototype, 'segment']]) {
    assert.deepEqual(planted(proto, { [key]: broken }, () => [cutPreview(long), cutPreview(wordy), cutPreview(solid)]),
      want, key);
  }
});

test('a preview text or limit not of its type is refused, never coerced', () => {
  let calls = 0;
  const text = { toString: () => { calls++; return 'Seed swaps.'; } };
  refused(() => cutPreview(/** @type {any} */ (text)));
  assert.equal(calls, 0);
  refused(() => cutPreview('Seed swaps.', /** @type {any} */ ('140')));
  refused(() => cutPreview('Seed swaps.', 0.5));
});

test('Object.prototype never supplies chunks, copy text or a document', () => {
  const evil = [{ nodes: [node('evil', 'paragraph', { text: 'Evil words' })] }];
  const bare = /** @type {any} */ ({ id: 'n' });
  refused(() => planted(Object.prototype, { chunks: evil }, () => planInbox(inboxOf(bare))));
  const plain = { ...inboxOf(), subject: { source: 'heading' } };
  refused(() => planted(Object.prototype, { text: 'Evil subject' }, () => planInbox(/** @type {any} */ (plain))));
  const schema = /** @type {any} */ ({ type: 'page', fields: [{ name: 'issue', title: 'Issue', type: 'string' }] });
  const authored = { ...inboxOf(), preheader: { text: 'Issue {{ doc.fields.issue }}', source: 'explicit' } };
  assert.throws(() => planted(Object.prototype, { doc: { issue: 'Evil' } }, () => planInbox(authored, { schema })),
    /missing field/);
});

test('no getter runs on the inbox, the mail, a chunk, a node, its content or the context', () => {
  let calls = 0;
  const getter = (target, key, value) => Object.defineProperty(target, key, { enumerable: true,
    get: () => { calls++; return value; } });
  const mail = mailOf();
  refused(() => planInbox(getter({ subject: words('S'), preheader: words('P') }, 'mail', mail)));
  refused(() => planInbox(inboxOf(getter({ id: 'news' }, 'chunks', mail.chunks))));
  refused(() => planInbox(inboxOf({ id: 'news', chunks: [getter({}, 'nodes', [lead()])] })));
  refused(() => planInbox(inboxOf(mailOf([getter({ id: 'lead', sourceType: 'paragraph' }, 'content', {})]))));
  refused(() => planInbox(inboxOf(mailOf([node('lead', 'paragraph', getter({}, 'text', 'Seed'))]))));
  refused(() => planInbox(inboxOf(getter(mailOf(), 'sectionData', { pageUrl: '/news' }))));
  refused(() => planInbox(inboxOf(), getter({}, 'doc', {})));
  refused(() => startsAsTemplate(getter({ id: 'lead', sourceType: 'paragraph' }, 'content', {})));
  assert.equal(calls, 0);
});

test('Array.prototype never fills a hole, and a list with a stray key is refused', () => {
  const holey = [title(), , lead()];
  refused(() => planted(Array.prototype, { 1: node('evil', 'paragraph', { text: 'Evil words' }) },
    () => planInbox(inboxOf(mailOf(/** @type {any} */ (holey))))));
  assert.equal(Array.prototype.length, 0);
  const stray = Object.assign([title(), lead()], { extra: lead() });
  refused(() => planInbox(inboxOf(mailOf(stray))));
  refused(() => planInbox(inboxOf(/** @type {any} */ ({ id: 'news', chunks: { 0: { nodes: [] }, length: 1 } }))));
});

test('a proxy trap that throws leaves a fresh TypeError, and no get trap runs', () => {
  const thrown = new TypeError('mail inbox: forged');
  const hostile = (target) => new Proxy(target, { get() { throw thrown; }, getOwnPropertyDescriptor() { throw thrown; },
    ownKeys() { throw thrown; }, has() { throw thrown; } });
  const fresh = (run) => assert.throws(run, (error) => error instanceof TypeError && error !== thrown);
  fresh(() => planInbox(hostile(inboxOf())));
  fresh(() => planInbox(inboxOf(hostile(mailOf()))));
  fresh(() => planInbox(inboxOf(mailOf(hostile([title(), lead()])))));
  fresh(() => planInbox(inboxOf(mailOf([node('lead', 'paragraph', hostile({ text: 'Seed' }))]))));
  const { proxy, revoke } = Proxy.revocable(mailOf(), {});
  revoke();
  refused(() => planInbox(inboxOf(proxy)));
  let gets = 0;
  const counted = (target) => new Proxy(target, { get: (t, key) => { gets++; return t[key]; } });
  assert.match(body(planInbox(counted({ ...inboxOf(), mail: counted(mailOf()) }))), /Seed swaps/);
  assert.equal(gets, 0);
});

test('Set.prototype.has and Array.prototype.flatMap, filter or some changed after load change nothing', () => {
  const want = body(planInbox(inboxOf()));
  assert.match(want, /Seed swaps are on Saturday\./);
  assert.doesNotMatch(want, /Back to the top/);
  const has = Set.prototype.has;
  const fakeHas = function (value) { return typeof value === 'string' ? false : Reflect.apply(has, this, [value]); };
  assert.equal(body(planted(Set.prototype, { has: fakeHas }, () => planInbox(inboxOf()))), want);
  const empty = () => [];
  assert.equal(body(planted(Array.prototype, { flatMap: empty }, () => planInbox(inboxOf()))), want);
  const all = function () { return this; };
  assert.equal(body(planted(Array.prototype, { filter: all }, () => planInbox(inboxOf()))), want);
  assert.equal(planted(Array.prototype, { some: () => true }, () => startsAsTemplate(lead())), false);
});

test('a proxy list whose own keys hide an item behind a stray key is refused', () => {
  const nodes = new Proxy([lead()], { ownKeys: () => ['length', 'extra'] });
  refused(() => planInbox(inboxOf(mailOf(nodes))));
  refused(() => planInbox(inboxOf(mailOf(new Proxy([lead()], { ownKeys: () => ['length', '00'] })))));
});

test('a mail id not a string is refused, and its traps never run', () => {
  const thrown = new Error('trap');
  const id = new Proxy({}, { get() { throw thrown; } });
  refused(() => planInbox(inboxOf({ ...mailOf(), id })));
  refused(() => planInbox(inboxOf({ ...mailOf(), id: 7 })));
});

test('no Object.prototype getter runs on a block read for starter words', () => {
  let calls = 0;
  const saved = Reflect.getOwnPropertyDescriptor(Object.prototype, 'href');
  Reflect.defineProperty(Object.prototype, 'href', { configurable: true, get: () => { calls++; return undefined; } });
  try {
    assert.equal(startsAsTemplate(lead()), false);
    assert.equal(startsAsTemplate(top()), false);
  } finally {
    if (saved) Reflect.defineProperty(Object.prototype, 'href', saved);
    else Reflect.deleteProperty(Object.prototype, 'href');
  }
  assert.equal(calls, 0);
});
