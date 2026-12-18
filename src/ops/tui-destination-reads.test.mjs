import assert from 'node:assert/strict';
import test from 'node:test';
import { actionDestination, actionLabel, PAGE_TOP, paneDestination } from './tui-destination.js';

/** Runs `run` with `owner[key]` set to `value`, and restores the key as it was, even when `run` throws. */
function patched(owner, key, value, run) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { value, writable: true, configurable: true, enumerable: false });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

/** A proxy over `target` that counts every trap by name and key. */
function counted(target) {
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
      return Reflect.ownKeys(object);
    },
    getOwnPropertyDescriptor(object, key) {
      seen.describe.set(key, (seen.describe.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
  });
  return { proxy, seen };
}

test('a polluted prototype never stands in for a pane or block key', () => {
  const got = patched(Object.prototype, 'href', 'https://example.test/elsewhere', () =>
    [actionDestination({ type: 'action' }), paneDestination({ type: 'link', block: {} })]);
  assert.deepEqual(got, ['', '']);
  assert.equal(patched(Object.prototype, 'type', 'action', () => actionDestination({ href: '/guide' })), '');
  assert.equal(patched(Object.prototype, 'block', { href: '/elsewhere' }, () =>
    paneDestination({ type: 'action', href: '/guide' })), '/guide');
  assert.equal(patched(String.prototype, 'type', 'link', () => paneDestination({ href: '/guide', block: 'x' })), '');
  assert.equal(patched(Object.prototype, 'binding', { field: 'title' }, () =>
    paneDestination({ type: 'link', href: '/guide' })), '/guide');
});

test('a getter, a block\'s or a binding\'s, is refused without running', () => {
  let runs = 0;
  const block = { type: 'action', get href() { runs++; return '/guide'; } };
  const typed = { get type() { runs++; return 'link'; }, href: '/guide' };
  assert.deepEqual([actionDestination(block, 's1'), paneDestination({ block }), actionDestination(typed),
    paneDestination(typed)], ['', '', '', '']);
  assert.equal(runs, 0);
  const binding = { get field() { runs++; return 'title'; } };
  assert.equal(paneDestination({ type: 'link', href: '/guide', binding }), '');
  assert.equal(runs, 0);
});

test('a pane that is its own block, behind a proxy, is described once per key and never asked with get', () => {
  const target = { type: 'action', href: '#s1' };
  const { proxy, seen } = counted(target);
  target.block = proxy;
  assert.equal(paneDestination(proxy, 's1'), PAGE_TOP);
  assert.equal(actionDestination(proxy, 's1'), PAGE_TOP);
  assert.deepEqual([seen.get, seen.has, seen.ownKeys], [0, 0, 0]);
  // Two calls, each with its own reader: every key is described at most once per call.
  assert.ok([...seen.describe.values()].every((count) => count <= 2), JSON.stringify([...seen.describe]));
  const once = counted({ type: 'link', href: '/guide', binding: { field: 'title' } });
  assert.equal(paneDestination({ block: once.proxy, href: '/x' }), '');
  assert.deepEqual([once.seen.get, ...once.seen.describe.values()], [0, 1]);
});

test('a trap that throws or a revoked proxy gives no destination and throws nothing', () => {
  const hostile = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); },
    get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); } });
  const { proxy: revoked, revoke } = Proxy.revocable({ type: 'link', href: '/guide' }, {});
  revoke();
  for (const value of [hostile, revoked]) {
    assert.equal(actionDestination(value), '');
    assert.equal(paneDestination(value), '');
    assert.equal(paneDestination({ type: 'link', href: '/guide', block: value }), '');
  }
});

test('replaced Set, Map, Array, Object and RegExp members change no answer', () => {
  const has = () => false;
  const got = patched(Set.prototype, 'has', has, () => patched(Map.prototype, 'get', () => undefined, () =>
    [actionLabel('action', 'Go'), actionLabel('link', 'Go'), actionDestination({ type: 'link', href: '/guide' })]));
  assert.deepEqual(got, ['[ Go ]', 'Go', '/guide']);
  const real = Object.getOwnPropertyDescriptor;
  const lying = (object, key) => key === 'binding'
    ? { value: { field: 'title' }, enumerable: true, writable: true, configurable: true } : real(object, key);
  assert.equal(patched(Object, 'getOwnPropertyDescriptor', lying, () =>
    actionDestination({ type: 'link', href: '/guide', binding: null })), '/guide');
  assert.equal(patched(Array, 'isArray', () => true, () =>
    actionDestination({ type: 'link', href: '/guide', binding: { field: 'title' } })), '');
  const test = RegExp.prototype.test;
  const blind = function (value) {
    return this.source === '[\\s\\p{Cf}]' ? false : Reflect.apply(test, this, [value]);
  };
  assert.equal(patched(RegExp.prototype, 'test', blind, () =>
    paneDestination({ type: 'link', href: '/guide\u200bpath' })), '');
});
