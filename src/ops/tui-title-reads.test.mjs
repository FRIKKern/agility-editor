import assert from 'node:assert/strict';
import test from 'node:test';
import { blockTitle, hasText, wrapTitle } from './tui-title.js';

/** Runs `run` with `owner[key]` defined as `entry`, then restores the key and Array.prototype's length as they were. */
function patched(owner, key, entry, run) {
  const before = Object.getOwnPropertyDescriptor(owner, key), length = Array.prototype.length;
  Object.defineProperty(owner, key, { configurable: true, enumerable: false, ...entry });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
    Array.prototype.length = length;
  }
}

/** Checks for a fresh TypeError of this module, never a trap's own, whose message matches `pattern`. */
const refused = (pattern = /./) => (/** @type {unknown} */ error) => error instanceof TypeError
  && /^tui-title: /.test(error.message) && pattern.test(error.message);

test('a polluted Object.prototype never titles a block', () => {
  assert.equal(patched(Object.prototype, 'label', { value: 'Polluted' }, () =>
    blockTitle({ type: 'paragraph' }, false)), 'Paragraph');
  assert.equal(patched(Object.prototype, 'type', { value: 'divider' }, () => blockTitle({}, false)), 'Block');
  assert.equal(patched(Object.prototype, 'caption', { value: 'Polluted' }, () =>
    blockTitle({ type: 'image' }, true)), '');
});

test('a getter on a block or its parts never runs and gives no words', () => {
  let runs = 0;
  const got = () => {
    runs++;
    return 'Got';
  };
  const heading = Object.defineProperty({ type: 'heading', text: 'Own words' }, 'heading', { get: got,
    enumerable: true });
  assert.equal(blockTitle(heading, false), 'Own words');
  const child = Object.defineProperty({}, 'caption', { get: got, enumerable: true });
  assert.equal(blockTitle({ type: 'video', label: 'Label', child }, true), 'Label');
  const card = Object.defineProperty({ text: 'Body' }, 'title', { get: got, enumerable: true });
  assert.equal(blockTitle({ type: 'cards', items: [card] }, false), 'Body');
  assert.equal(runs, 0);
});

test('a hole in a list is refused, and Array.prototype never supplies a card', () => {
  const plant = { value: { title: 'Polluted' }, writable: true };
  // eslint-disable-next-line no-sparse-arrays
  assert.throws(() => patched(Array.prototype, '0', plant, () => blockTitle({ type: 'cards', items: [, { title:
    'Own' }] }, false)), refused(/hole/));
  assert.equal(patched(Array.prototype, '0', plant, () => blockTitle({ type: 'cards', items: [] }, false)), 'Cards');
  assert.equal(Array.prototype.length, 0);
});

test('replaced String, Array, RegExp and Intl members change no title or line', () => {
  const swap = { value() { return 'Hijacked'; }, writable: true };
  assert.equal(patched(String.prototype, 'trim', swap, () => blockTitle({ type: 'image', label: ' A label ' }, true)),
    'A label');
  assert.equal(patched(Array.prototype, 'find', swap, () => blockTitle({ type: 'heading', text: 'Words' }, false)),
    'Words');
  const never = { value() { return false; }, writable: true };
  assert.equal(patched(RegExp.prototype, 'test', never, () => hasText('Words')), true);
  assert.equal(patched(RegExp.prototype, 'test', never, () => blockTitle({ type: 'heading', text: 'Words' }, false)),
    'Words');
  assert.deepEqual(patched(RegExp.prototype, 'test', never, () => wrapTitle('abcd', 4)), ['abcd']);
  assert.deepEqual(patched(String.prototype, 'replace', swap, () => wrapTitle('a\tb', 10)), ['a    b']);
  const iterator = { value: function* hijacked() { yield 'Hijacked'; }, writable: true };
  assert.equal(patched(Array.prototype, Symbol.iterator, iterator, () =>
    blockTitle({ type: 'paragraph', label: 'Own' }, false)), 'Own');
  const segments = { value() { return [{ segment: 'Hijacked' }]; }, writable: true };
  assert.deepEqual(patched(Intl.Segmenter.prototype, 'segment', segments, () => wrapTitle('ab', 10)), ['ab']);
  const steps = Object.getPrototypeOf(new Intl.Segmenter().segment('')[Symbol.iterator]());
  const done = { value() { return { done: true }; }, writable: true };
  assert.deepEqual(patched(steps, 'next', done, () => wrapTitle('ab', 10)), ['ab']);
  const lost = { value() { return 0; }, writable: true };
  assert.deepEqual(patched(Array.prototype, 'push', lost, () => wrapTitle('a\nb', 10)), ['a', 'b']);
});

test('a prototype setter never takes a wrapped line', () => {
  let taken = 0;
  const trap = { set() { taken++; }, get() { return undefined; } };
  assert.deepEqual(patched(Array.prototype, '1', trap, () => wrapTitle('a\nb', 10)), ['a', 'b']);
  assert.deepEqual(patched(Array.prototype, '1', trap, () => wrapTitle('abc', 1)), ['a', 'b', 'c']);
  assert.equal(taken, 0);
  assert.equal(Array.prototype.length, 0);
});

test('a throwing trap or a revoked proxy throws a fresh TypeError, never the trap\'s own', () => {
  const thrown = new Error('trap');
  const fail = () => {
    throw thrown;
  };
  const hostile = new Proxy({}, { get: fail, getOwnPropertyDescriptor: fail, ownKeys: fail, has: fail });
  const { proxy: revoked, revoke } = Proxy.revocable({ title: 'Gone' }, {});
  revoke();
  const blocks = [hostile, revoked, { type: 'video', child: hostile }, { type: 'cards', items: [hostile] },
    { type: 'cards', items: revoked }, { type: 'callout', text: hostile, content: 'Words' }];
  for (const block of blocks) {
    assert.throws(() => blockTitle(block, true), (error) => error !== thrown && refused()(error));
  }
});
