// block-name.js reads a block as own data, after page code has tampered with built-ins. All data here is synthetic.
import { equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { blockLabel, blockName, canvasLabel } from './block-name.js';

const OriginalTypeError = TypeError;

/** Runs `body` with `target[key]` defined by `entry`, puts back exactly what was there, and gives what `body` gave.
 * @template T @param {object} target @param {PropertyKey} key @param {PropertyDescriptor} entry
 * @param {() => T} body @returns {T} */
function planted(target, key, entry, body) {
  const before = Object.getOwnPropertyDescriptor(target, key);
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  Object.defineProperty(target, key, { configurable: true, ...('value' in entry ? { writable: true } : {}), ...entry });
  try {
    return body();
  } finally {
    if (before) Object.defineProperty(target, key, before);
    else delete target[key];
    if (length) Object.defineProperty(Array.prototype, 'length', length);
  }
}

const boom = () => {
  throw new Error('page code ran');
};

test('a getter on the block never runs and an accessor is no name', () => {
  let calls = 0;
  const block = { id: 'h1', type: 'heading', heading: ' Harbour notes ' };
  Object.defineProperty(block, 'label', { enumerable: true, get: () => (calls += 1, 'From a getter') });
  equal(blockLabel(block), 'Harbour notes');
  equal(canvasLabel(block), 'Harbour notes');
  equal(blockName(block), 'Harbour notes');
  equal(calls, 0);
});

test('names planted on Object.prototype are never read', () => {
  const got = planted(Object.prototype, 'title', { value: 'Polluted' }, () =>
    planted(Object.prototype, 'type', { value: 'figure' }, () => [
      blockLabel(/** @type {any} */ ({ id: 'p1' })),
      canvasLabel({ id: 'p1', type: 'paragraph', text: '' }),
      canvasLabel({ id: 'd1', type: 'divider' }),
    ]));
  equal(got[0], 'p1');
  equal(got[1], 'Paragraph');
  equal(got[2], 'Divider');
});

test('an empty card list never reaches Array.prototype[0]', () => {
  const got = planted(Array.prototype, 0, { value: 'Planted card' }, () =>
    [canvasLabel({ id: 'c1', type: 'cards' }), canvasLabel({ id: 'c1', type: 'cards' }, '')]);
  equal(got[0], 'Cards');
  equal(got[1], '');
  equal(Array.prototype.length, 0);
});

test('String.prototype.trim replaced after load changes no name', () => {
  const block = { id: 'h1', type: 'heading', heading: '  Welcome  ' };
  const got = planted(String.prototype, 'trim', { value: boom }, () => [blockLabel(block), canvasLabel(block)]);
  equal(got[0], 'Welcome');
  equal(got[1], 'Welcome');
});

test('Array.prototype members replaced after load change no name', () => {
  for (const key of ['find', 'map', 'filter', 'join', Symbol.iterator]) {
    const got = planted(Array.prototype, key, { value: boom }, () => [
      blockLabel({ id: 'h1', type: 'heading', title: 'Opening hours' }),
      canvasLabel({ id: 'h1', type: 'heading', heading: 'Opening hours' }),
      canvasLabel({ id: 'm1', type: 'callout', tone: 'metric', title: ' 12 ', text: 'Boats' }),
    ]);
    equal(got[0], 'Opening hours', String(key));
    equal(got[1], 'Opening hours', String(key));
    equal(got[2], '12, Boats', String(key));
  }
});

test('a proxy whose get trap throws is read through its descriptors, never its get trap', () => {
  const block = new Proxy({ id: 'q1', type: 'quote', label: 'Tide table' }, { get: boom });
  equal(blockLabel(block), 'Tide table');
  equal(canvasLabel(block), 'Tide table');
  equal(blockName(block), 'Tide table');
});

test('a proxy whose traps throw is refused with a fresh TypeError, and blockName names it Block', () => {
  const trap = new Error('trap');
  const thrown = () => {
    throw trap;
  };
  for (const name of ['ownKeys', 'getOwnPropertyDescriptor']) {
    const block = new Proxy({ id: 'x', type: 'heading', heading: 'Hidden' }, { [name]: thrown, get: thrown });
    for (const read of [() => blockLabel(block), () => canvasLabel(block)]) {
      throws(read, (error) => error instanceof OriginalTypeError && error !== trap && /block/i.test(error.message));
    }
    equal(blockName(block), 'Block', name);
  }
});

test('a revoked proxy is refused in plain words and blockName names it Block', () => {
  const { proxy, revoke } = Proxy.revocable({ id: 'r1', type: 'heading', heading: 'Gone' }, {});
  revoke();
  throws(() => blockLabel(proxy), /A block is read as plain data/);
  throws(() => canvasLabel(proxy), /A block is read as plain data/);
  equal(blockName(proxy), 'Block');
});

test('TypeError, Reflect and Object members replaced after load change nothing', () => {
  const block = { id: 'h1', type: 'heading', heading: 'Ferry' };
  Object.defineProperty(block, 'label', { enumerable: true, get: boom });
  const saved = /** @type {const} */ ([Reflect.ownKeys, Reflect.getOwnPropertyDescriptor, Reflect.apply, Object.hasOwn,
    Array.isArray]);
  globalThis.TypeError = /** @type {any} */ (boom);
  Object.assign(Reflect, { ownKeys: boom, getOwnPropertyDescriptor: boom, apply: boom });
  Object.assign(Object, { hasOwn: boom });
  Object.assign(Array, { isArray: boom });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  let label, caught;
  try {
    label = blockLabel(block);
    canvasLabel(/** @type {any} */ (proxy));
  } catch (error) {
    caught = error;
  } finally {
    globalThis.TypeError = OriginalTypeError;
    const [keys, describe, apply, hasOwn, isArray] = saved;
    Object.assign(Reflect, { ownKeys: keys, getOwnPropertyDescriptor: describe, apply });
    Object.assign(Object, { hasOwn });
    Object.assign(Array, { isArray });
  }
  equal(label, 'Ferry');
  ok(caught instanceof OriginalTypeError);
  ok(/A block is read as plain data/.test(caught.message));
});

test('keys planted on Object.prototype, a setter among them, never reach the read block', () => {
  let sets = 0;
  const got = planted(Object.prototype, 'heading', { get: () => 'Polluted', set: () => (sets += 1) }, () =>
    [blockLabel({ id: 'h9', type: 'heading' }), canvasLabel({ id: 'h9', type: 'heading' })]);
  equal(got[0], 'h9');
  equal(got[1], 'Heading');
  equal(sets, 0);
});

test('a hole in a card list never reads Array.prototype[0]: the list is refused, blockName says its type', () => {
  const block = { id: 'c2', type: 'cards', items: Array(1) };
  const got = planted(Array.prototype, 0, { value: { title: 'Planted' } }, () => {
    let caught;
    try {
      canvasLabel(block);
    } catch (error) {
      caught = error;
    }
    return [caught, blockName(block)];
  });
  ok(got[0] instanceof OriginalTypeError);
  ok(/card list is read as plain data/.test(got[0].message));
  equal(got[1], 'Cards');
  equal(Array.prototype.length, 0);
});

test('a card list whose length trap throws, or with an accessor item, is refused with a fresh TypeError', () => {
  const trap = new Error('trap');
  const thrown = () => {
    throw trap;
  };
  const items = new Proxy([{ title: 'Hidden' }], {
    getOwnPropertyDescriptor: (target, key) =>
      key === 'length' ? thrown() : Reflect.getOwnPropertyDescriptor(target, key),
    get: thrown,
  });
  const accessor = [];
  Object.defineProperty(accessor, 0, { enumerable: true, get: boom });
  for (const list of [items, accessor]) {
    const block = { id: 'c3', type: 'cards', items: list };
    throws(() => canvasLabel(block), (error) => error instanceof OriginalTypeError && error !== trap
      && /card list is read as plain data/.test(error.message));
    equal(blockName(block), 'Cards');
  }
});

test('a card is read as own data: a getter on it never runs, its slots and later cards still name it', () => {
  let calls = 0;
  const card = { text: ' Quay opening times ' };
  Object.defineProperty(card, 'title', { enumerable: true, get: () => (calls += 1, 'From a getter') });
  equal(canvasLabel({ id: 'c4', type: 'cards', items: [card] }), 'Quay opening times');
  equal(canvasLabel({ id: 'c5', type: 'cards', items: [{}, { slots: { title: 'Ferry' } }] }), 'Ferry');
  const lead = { id: 'c6', type: 'cards', slots: { body: 'Lead card' }, items: [{ title: 'Later' }] };
  equal(canvasLabel(lead), 'Lead card');
  equal(calls, 0);
});
