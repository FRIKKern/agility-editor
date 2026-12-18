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

/** A proxy over `target` that counts get, has and ownKeys, and every description by key. */
function counted(target, keys = (object) => Reflect.ownKeys(object)) {
  const seen = { get: 0, has: 0, ownKeys: 0, describe: new Map() };
  const proxy = new Proxy(target, {
    get(object, key, receiver) {
      seen.get++;
      return Reflect.get(object, key, receiver);
    },
    has(object, key) {
      seen.has++;
      return Reflect.has(object, key);
    },
    ownKeys(object) {
      seen.ownKeys++;
      return keys(object);
    },
    getOwnPropertyDescriptor(object, key) {
      seen.describe.set(key, (seen.describe.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
  });
  return { proxy, seen };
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

test('a block behind a proxy, even one that holds itself, is described once per key and never asked with get', () => {
  const target = { type: 'heading', text: 'Harbour notes' };
  const { proxy, seen } = counted(target);
  target.child = proxy;
  target.slots = proxy;
  assert.equal(blockTitle(proxy, true), 'Harbour notes');
  assert.deepEqual([seen.get, seen.has, seen.ownKeys], [0, 0, 1]);
  assert.ok([...seen.describe.values()].every((count) => count === 1), JSON.stringify([...seen.describe]));
  const items = counted([{ title: 'One' }, { title: 'Two' }]);
  assert.equal(blockTitle({ type: 'cards', items: items.proxy, also: items.proxy }, false), 'One');
  assert.deepEqual([items.seen.get, items.seen.ownKeys, items.seen.describe.get('length')], [0, 1, 1]);
});

test('a key the proxy does not list among its own keys is no data', () => {
  const { proxy, seen } = counted({ type: 'paragraph', label: 'Unlisted' }, () => ['type']);
  assert.equal(blockTitle(proxy, false), 'Paragraph');
  assert.equal(seen.describe.has('label'), false);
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

test('a list length no list has is refused', () => {
  for (const value of [2 ** 32, -1, 1.5, '1']) {
    const items = new Proxy([{ title: 'One' }], {
      getOwnPropertyDescriptor(target, key) {
        const own = Reflect.getOwnPropertyDescriptor(target, key);
        return key === 'length' ? { ...own, value } : own;
      },
    });
    assert.throws(() => blockTitle({ type: 'cards', items }, false), refused(/length/), String(value));
  }
});

test('a title or width that is not a string or number, or a block that is no record, is refused unread', () => {
  let runs = 0;
  const title = { toString() { runs++; return 'x'; } };
  const cols = { valueOf() { runs++; return 10; } };
  assert.throws(() => wrapTitle(title, 10), refused(/title/));
  assert.throws(() => wrapTitle('x', cols), refused(/width/));
  for (const block of [null, undefined, 'paragraph', 7]) {
    assert.throws(() => blockTitle(block, false), refused(/record/));
  }
  assert.equal(runs, 0);
});
