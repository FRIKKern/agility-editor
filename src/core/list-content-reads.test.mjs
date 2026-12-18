// list-content.js reads a stored list item and a draft as own enumerable data, each key once per call, writes past any
// setter on a prototype, and reads a hostile proxy as a record with no fields.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as content from './list-content.js';

// Typed loosely: these tests pass what no caller should.
const { itemDraft, writeItem } = /** @type {any} */ (content);
const objectProto = /** @type {any} */ (Object.prototype);

/** A proxy over `target` that counts every trap that reads a key (get, getOwnPropertyDescriptor, has). */
function counted(target) {
  const counts = new Map();
  const bump = (key) => counts.set(String(key), (counts.get(String(key)) ?? 0) + 1);
  const proxy = new Proxy(target, {
    get(t, key, r) { bump(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
    has(t, key) { bump(key); return Reflect.has(t, key); },
  });
  return { proxy, counts };
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

test('a draft runs no getter on the stored item and is not made rich by one', () => {
  let runs = 0;
  const stored = { get text() { runs += 1; return [{ text: 'Got' }]; }, checked: true };
  const draft = itemDraft(stored);
  assert.equal(runs, 0);
  assert.equal(draft.rich, false);
  assert.equal(draft.text, '');
  assert.equal(draft.checked, true);
  assert.equal(draft.stored, stored);
});

test('a key polluted onto Object.prototype makes no draft rich', () => {
  try {
    objectProto.text = [{ text: 'Polluted' }];
    const draft = itemDraft({ checked: false });
    assert.equal(draft.rich, false);
    assert.equal(draft.key, 'text');
    assert.equal(draft.text, '');
  } finally {
    delete objectProto.text;
  }
});

test('a stored proxy is read once per key, by its descriptors, and never by get', () => {
  const { proxy, counts } = counted({ text: [{ text: 'Run' }], checked: true });
  const draft = itemDraft(proxy);
  assert.equal(draft.rich, true);
  assert.equal(draft.text, 'Run');
  assert.equal(draft.checked, true);
  assert.deepEqual([...counts], [['text', 1], ['checked', 1]]);
});

test('a revoked or throwing stored proxy makes an empty draft and throws nothing', () => {
  const throwing = new Proxy({ text: 'Hi' }, { get() { throw new Error('trap'); } });
  const dead = revoked();
  for (const stored of [dead, throwing]) {
    const draft = itemDraft(stored);
    assert.equal(draft.stored, stored);
    assert.equal(draft.rich, false);
  }
  assert.equal(itemDraft(throwing).text, 'Hi');
  assert.equal(itemDraft(dead).text, '');
});

test('writing runs no getter on the stored item and copies only its own data', () => {
  let runs = 0;
  const stored = { text: 'Old', get note() { runs += 1; return 'got'; }, checked: false };
  const next = writeItem(itemDraft(stored), 'New', false);
  assert.equal(runs, 0);
  assert.deepEqual(next, { text: 'New', checked: false });
});

test('writing meets no setter on Object.prototype', () => {
  const seen = [];
  try {
    for (const key of ['text', 'checked']) {
      Object.defineProperty(Object.prototype, key, { set(value) { seen.push([key, value]); }, configurable: true });
    }
    const words = writeItem(itemDraft({ checked: false }), 'Buy milk', false);
    const plain = writeItem(itemDraft('Buy milk'), 'Buy milk', true);
    assert.deepEqual(Object.getOwnPropertyDescriptor(words, 'text')?.value, 'Buy milk');
    assert.deepEqual(Object.getOwnPropertyDescriptor(plain, 'checked')?.value, true);
    assert.deepEqual(seen, []);
  } finally {
    delete objectProto.text;
    delete objectProto.checked;
  }
});

test('writing reads the stored proxy by descriptors only, and a throwing one throws nothing', () => {
  const { proxy, counts } = counted({ text: 'Old', checked: false });
  assert.deepEqual(writeItem({ ...itemDraft({ text: 'Old', checked: false }), stored: proxy }, 'New', true),
    { text: 'New', checked: true });
  assert.equal(counts.get('text'), 1);
  assert.equal(counts.get('checked'), 1);
  const throwing = new Proxy({ text: 'Old' }, { get() { throw new Error('trap'); } });
  assert.deepEqual(writeItem({ ...itemDraft('Old'), stored: throwing }, 'New', false), { text: 'New' });
});

test('a draft proxy is read once per field and never by get', () => {
  const { proxy, counts } = counted({ ...itemDraft({ text: 'Old', checked: false }) });
  assert.deepEqual(writeItem(proxy, 'New', false), { text: 'New', checked: false });
  for (const key of ['stored', 'text', 'rich', 'checked', 'key']) assert.equal(counts.get(key), 1, key);
});
