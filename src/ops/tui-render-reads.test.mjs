import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrame } from './tui-render.js';

const pane = (id, more = {}) => ({ id, type: 'paragraph', text: `Words of ${id}`, ...more });
const nodes = () => [pane('a'), pane('b')];
const UNREADABLE = { name: 'TypeError', message: 'terminal input must be own data' };

test('a pane list with a hole, an extra key or a non-canonical index is refused', () => {
  const hole = nodes();
  delete hole[1];
  assert.throws(() => renderTuiFrame(hole), UNREADABLE);
  assert.throws(() => renderTuiFrame(Object.assign(nodes(), { extra: 1 })), UNREADABLE);
  for (const key of ['01', '-0', '0.5', '4294967295']) {
    const list = new Proxy(nodes(), {
      ownKeys: () => ['0', key, 'length'],
      getOwnPropertyDescriptor: (target, at) => at === key
        ? { value: pane('c'), writable: true, enumerable: true, configurable: true }
        : Reflect.getOwnPropertyDescriptor(target, at),
    });
    assert.throws(() => renderTuiFrame(list), UNREADABLE, key);
  }
  const getter = Object.defineProperty(nodes(), 1, { enumerable: true, configurable: true, get: () => pane('b') });
  assert.throws(() => renderTuiFrame(getter), UNREADABLE);
});

test('a throwing or revoked proxy throws a fresh TypeError', () => {
  const throwing = new Proxy(nodes(), { ownKeys() { throw new RangeError('trap'); } });
  assert.throws(() => renderTuiFrame(throwing), UNREADABLE);
  const list = Proxy.revocable(nodes(), {});
  list.revoke();
  assert.throws(() => renderTuiFrame(list.proxy), UNREADABLE);
  const node = Proxy.revocable(pane('a'), {});
  node.revoke();
  assert.throws(() => renderTuiFrame([node.proxy]), UNREADABLE);
  const opts = Proxy.revocable({}, {});
  opts.revoke();
  assert.throws(() => renderTuiFrame(nodes(), opts.proxy), UNREADABLE);
});

test('art rows are read as a dense own list', () => {
  const figure = { id: 'f', type: 'figure', fallback: { kind: 'media', alt: 'A map' } };
  const rows = Object.defineProperty(['▀▀'], 0, { enumerable: true, configurable: true, get: () => '▀▀' });
  assert.throws(() => renderTuiFrame([figure], { art: { f: rows } }), UNREADABLE);
  const sparse = ['▀▀', '▀▀'];
  delete sparse[0];
  assert.throws(() => renderTuiFrame([figure], { art: { f: sparse } }), UNREADABLE);
  assert.match(renderTuiFrame([figure], { art: { f: ['▀▀'] } }), /▀▀/u);
});
