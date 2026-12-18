import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrame } from './tui-render.js';

const pane = (id, more = {}) => ({ id, type: 'paragraph', text: `Words of ${id}`, ...more });
const nodes = () => [pane('a'), pane('b')];
const BASE = renderTuiFrame(nodes());
const UNREADABLE = { name: 'TypeError', message: 'terminal input must be own data' };
const NO_IDS = { name: 'TypeError', message: 'terminal panes need non-empty block ids' };

/** Runs `run` with `owner[key]` defined as `entry`, then puts the key and Array.prototype's length back. */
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

test('a polluted Object.prototype gives no focus and no fallback to a pane', () => {
  patched(Object.prototype, 'focusId', { value: 'ghost', writable: true }, () => {
    assert.equal(renderTuiFrame(nodes()), BASE);
    assert.equal(renderTuiFrame(nodes(), {}), BASE);
  });
  patched(Object.prototype, 'fallback', { value: { kind: 'media' }, writable: true }, () => {
    assert.equal(renderTuiFrame(nodes(), { focusId: 'a' }), BASE);
  });
  assert.equal(Object.hasOwn(Object.prototype, 'focusId') || Object.hasOwn(Object.prototype, 'fallback'), false);
});

test('built-ins replaced after load change nothing', () => {
  patched(Array.prototype, 'join', { value: () => 'replaced', writable: true }, () => {
    assert.equal(renderTuiFrame(nodes()), BASE);
  });
});

test('getters on options and panes run never: an accessor is no value', () => {
  let calls = 0;
  const opts = Object.defineProperty({}, 'cols', { enumerable: true, get: () => (calls++, 40) });
  assert.equal(renderTuiFrame(nodes(), opts), BASE);
  const extra = Object.defineProperty(pane('b', { text: undefined }), 'text', {
    enumerable: true, get: () => (calls++, 'Late words'),
  });
  assert.equal(renderTuiFrame([pane('a'), extra]), renderTuiFrame([pane('a'), pane('b', { text: undefined })]));
  assert.equal(calls, 0);
  const named = Object.defineProperty(pane('a'), 'id', { enumerable: true, get: () => 'a' });
  assert.throws(() => renderTuiFrame([named]), NO_IDS);
});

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

test('a non-enumerable pane index is refused', () => {
  const hidden = Object.defineProperty(nodes(), 0, { value: pane('a'), enumerable: false });
  assert.throws(() => renderTuiFrame(hidden), UNREADABLE);
});

test('an empty pane list takes no focus from a polluted Array.prototype', () => {
  const empty = renderTuiFrame([]);
  patched(Array.prototype, 0, { value: pane('ghost'), writable: true }, () => {
    assert.equal(renderTuiFrame([]), empty);
  });
});
