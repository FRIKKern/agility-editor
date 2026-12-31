import assert from 'node:assert/strict';
import test from 'node:test';
import { detailRows, firstText, paneDetail, paneLabel } from './tui-detail.js';

/** Runs `run` with `owner[key]` defined as `entry`, and restores the key as it was, even when `run` throws. */
function patched(owner, key, entry, run) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { writable: true, configurable: true, enumerable: false, ...entry });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

/** A proxy over `target` that counts get, has and ownKeys, and every description by key. */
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

const rows = (node, cols = 40) => [...detailRows(node, cols)];

test('a polluted Object.prototype never names a pane or stands in for its block', () => {
  assert.equal(patched(Object.prototype, 'title', { value: 'Polluted' }, () => paneLabel({ type: 'divider' })),
    'Divider');
  assert.equal(patched(Object.prototype, 'block', { value: { title: 'Polluted' } }, () =>
    paneLabel({ type: 'divider' })), 'Divider');
  assert.equal(patched(Object.prototype, 'type', { value: 'callout' }, () =>
    rows({ block: { text: 'Words' } }).length), 0);
  // A quote's attribution read by the word helpers on the block: only the block's own key counts.
  const quote = { block: { type: 'quote', text: 'Words' } };
  assert.deepEqual(patched(Object.prototype, 'attribution', { value: 'Nobody' }, () =>
    [paneDetail(quote), rows(quote)]), [[], []]);
});

test('a getter on a pane or its block is no words and never runs', () => {
  let runs = 0;
  const node = { type: 'heading', get title() { runs++; return 'Got'; }, block: {
    type: 'callout', get title() { runs++; return 'Got'; }, text: 'Body words' } };
  assert.equal(paneLabel(node), 'Body words');
  assert.deepEqual(paneDetail(node), []);
  assert.deepEqual(rows(node), []);
  assert.equal(runs, 0);
});

test('a hole never reads Array.prototype, and firstText walks its own items only', () => {
  // eslint-disable-next-line no-sparse-arrays
  assert.equal(patched(Array.prototype, '0', { value: 'Polluted' }, () => firstText([, 'Own words'])), 'Own words');
  const items = [{ title: 'One' }, , { title: 'Three' }]; // eslint-disable-line no-sparse-arrays
  const node = { block: { type: 'cards', items } };
  assert.deepEqual(patched(Array.prototype, '1', { value: { title: 'Polluted' } }, () => paneDetail(node)),
    ['One', 'Three']);
});

test('replaced String and Array members change no words', () => {
  const swap = { value() { return 'Hijacked'; } };
  assert.equal(patched(String.prototype, 'replace', swap, () => firstText(['  Harbour \t notes '])), 'Harbour notes');
  assert.equal(patched(String.prototype, 'trim', swap, () => firstText([' Harbour '])), 'Harbour');
  const iterator = { value: function* hijacked() { yield 'Hijacked'; } };
  assert.equal(patched(Array.prototype, Symbol.iterator, iterator, () => firstText(['Harbour'])), 'Harbour');
  const split = { value() { return ['Hijacked']; } };
  const form = { block: { type: 'form', questions: [{ label: 'Name' }, { label: 'Email' }] } };
  const want = rows(form);
  assert.deepEqual(patched(String.prototype, Symbol.split, split, () => rows(form)), want);
});

test('a pane that is its own block, behind a proxy, is described once per key and never asked with get', () => {
  const target = { type: 'quote', text: 'Harbour notes', attribution: 'A reader' };
  const { proxy, seen } = counted(target);
  target.block = proxy;
  assert.equal(paneLabel(proxy), 'Harbour notes');
  assert.deepEqual([seen.get, seen.has, seen.ownKeys], [0, 0, 1]);
  assert.ok([...seen.describe.values()].every((count) => count === 1), JSON.stringify([...seen.describe]));
  seen.describe.clear();
  seen.ownKeys = 0;
  assert.deepEqual(rows(proxy), ['▎', '▎ — A reader']);
  assert.deepEqual([seen.get, seen.has, seen.ownKeys], [0, 0, 1]);
  assert.ok([...seen.describe.values()].every((count) => count === 1), JSON.stringify([...seen.describe]));
});

test('a shared list behind a proxy has its length and items described once', () => {
  const { proxy, seen } = counted([{ title: 'One' }, { title: 'Two' }]);
  const node = { block: { type: 'cards', items: proxy, also: proxy, more: { items: proxy } } };
  assert.deepEqual(paneDetail(node), ['One', 'Two']);
  assert.deepEqual([seen.get, seen.has, seen.ownKeys, seen.describe.get('length')], [0, 0, 1, 1]);
  const words = counted(['', 'Second']);
  assert.equal(firstText(words.proxy), 'Second');
  assert.deepEqual([words.seen.get, words.seen.describe.get('length')], [0, 1]);
});

test('a trap that throws or a revoked proxy is no data and throws nothing', () => {
  const hostile = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); },
    ownKeys() { throw new Error('trap'); }, get() { throw new Error('trap'); } });
  const { proxy: revoked, revoke } = Proxy.revocable({ title: 'Gone' }, {});
  revoke();
  for (const node of [hostile, revoked]) {
    assert.equal(paneLabel(node), 'Block');
    assert.deepEqual(paneDetail(node), []);
    assert.deepEqual(rows(node), []);
    assert.equal(firstText(node), '');
  }
  const pane = { type: 'heading', title: 'Kept', block: hostile };
  assert.deepEqual([paneLabel(pane), paneDetail(pane), rows(pane)], ['Kept', [], []]);
  assert.equal(paneLabel({ block: { type: 'quote', text: 'Kept', extra: revoked } }), 'Kept');
});

test('card words never come from Object.prototype or a replaced array iterator', () => {
  const empty = { title: 'Pane', block: { type: 'cards', items: [{}] } };
  assert.deepEqual(patched(Object.prototype, 'title', { value: 'Polluted' }, () => paneDetail(empty)), []);
  const node = { title: 'Pane', block: { type: 'cards', items: [{ title: 'One' }] } };
  const iterator = { value: function* hijacked() { yield { title: 'Injected' }; } };
  assert.deepEqual(patched(Array.prototype, Symbol.iterator, iterator, () => paneDetail(node)), ['One']);
});

test('a form whose submit is plain words never takes its destination from Object.prototype', () => {
  const node = { block: { type: 'form', title: 'Join', questions: [{ label: 'Name' }], submit: 'Send' } };
  const got = patched(Object.prototype, 'href', { value: 'https://elsewhere.test' }, () => paneDetail(node));
  assert.deepEqual(got, ['Name: [ — ]', '[ Send ]']);
});

test('a deep key no reading needs never overflows the stack', () => {
  let extra = {};
  for (let i = 0; i < 50000; i++) extra = { extra };
  assert.equal(paneLabel({ title: 'Kept', block: { extra } }), 'Kept');
  const node = { block: { type: 'callout', title: 'Look', text: 'Body', extra } };
  assert.deepEqual([paneLabel(node), paneDetail(node), rows(node)], ['Body', ['Look'], ['▌', '▌ Look']]);
});
