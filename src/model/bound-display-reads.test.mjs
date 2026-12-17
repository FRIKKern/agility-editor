// A block's binding, picture and alt are read from its own data, as validateBindings reads its binding: never from
// Object.prototype, never through an accessor, and never with a throw from a proxy's trap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundField, displaySchema, figureSource, frameWords, readerGap } from './bound-display.js';

/** Runs `fn` with `key` defined on Object.prototype, and always takes it off again. */
function withProto(key, value, fn) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    delete Object.prototype[key];
  }
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const nothing = new Proxy({}, new Proxy({}, { get: () => () => { throw undefined; } }));

test('an inherited binding or field binds no block', () => {
  const text = { id: 't', type: 'text', text: 'Hello' };
  assert.equal(withProto('binding', { field: 'title' }, () => boundField(text)), '');
  assert.equal(withProto('field', 'title', () => boundField({ ...text, binding: {} })), '');
  assert.deepEqual(withProto('binding', { field: 'title' }, () => displaySchema({ blocks: [text] }).fields), []);
  assert.equal(boundField({ ...text, binding: { field: 'title' } }), 'title');
});

test('a binding behind an accessor binds no block, and the accessor never runs', () => {
  let ran = 0;
  const block = Object.defineProperty({ type: 'text' }, 'binding', { enumerable: true,
    get: () => (ran++, { field: 'title' }) });
  assert.equal(boundField(block), '');
  assert.equal(boundField({ type: 'text', binding: Object.defineProperty({}, 'field', { enumerable: true,
    get: () => (ran++, 'title') }) }), '');
  assert.equal(ran, 0);
});

test('an inherited picture or alt never fills an empty image slot, and a reader still misses it', () => {
  const figure = { id: 'f', type: 'figure', child: { type: 'image' } };
  for (const key of ['src', 'alt']) {
    assert.equal(withProto(key, '/leak.png', () => frameWords(figure)), 'No image yet', key);
    assert.equal(withProto(key, '/leak.png', () => figureSource(figure)), undefined, key);
    assert.match(withProto(key, '/leak.png', () => readerGap(figure).message), /^No picture yet/, key);
  }
  assert.equal(frameWords({ ...figure, child: { alt: 'Ferry' } }), 'Ferry');
  assert.equal(figureSource({ ...figure, content: { src: '/own.png' } }), '/own.png');
});

test('a block, binding, child or content a trap makes unreadable is read as none, never a throw', () => {
  for (const hostile of [revoked(), nothing]) {
    assert.equal(boundField(hostile), '');
    assert.equal(boundField({ type: 'text', binding: hostile }), '');
    /** @type {any} */ const figure = { type: 'figure', child: hostile, content: hostile };
    assert.equal(frameWords(figure), 'No image yet');
    assert.equal(figureSource({ ...figure, content: undefined }), undefined);
  }
});
