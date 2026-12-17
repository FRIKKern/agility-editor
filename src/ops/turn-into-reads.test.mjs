import test from 'node:test';
import assert from 'node:assert/strict';
import { OpRefused } from './place.js';
import { applyTurnInto as turnInto } from './turn-into.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} section
 * @param {unknown} op */
const applyTurnInto = (section, op) => turnInto(/** @type {any} */ (section), /** @type {any} */ (op));

const callout = { id: 'b9', type: 'callout', title: 'Updates', subtitle: 'Details' };
const section = () => ({ type: 'section', id: 's1', blocks: [{ id: 'p1', type: 'paragraph', text: 'Hi' }, callout] });
const op = () => ({ op: 'turn-into', id: 'b9', type: 'cards', map: { title: 'slots.title' }, drops: ['subtitle'] });
const turned = { id: 'b9', type: 'cards', slots: { title: 'Updates' } };

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true, enumerable: false });
  try {
    run();
  } finally {
    delete proto[key];
  }
}

/** @param {() => unknown} fn @param {string} code */
function refuses(fn, code) {
  /** @type {any} */ let thrown = 'nothing';
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof OpRefused, `expected an OpRefused, got ${String(thrown)}`);
  assert.equal(thrown.code, code);
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const throwing = (target, value = undefined) => new Proxy(target, {
  get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
  getPrototypeOf() { throw value; }, has() { throw value; },
});

test('an op names its section and fence with its own data, never Object.prototype', () => {
  polluted(Object.prototype, 'section', 's2', () => {
    assert.deepEqual(applyTurnInto(section(), op()).section.blocks[1], turned);
  });
  polluted(Object.prototype, 'ifRev', 'stale', () => {
    assert.equal(Object.hasOwn(applyTurnInto(section(), op()).inverse, 'ifRev'), false);
  });
});

test('an op takes its verb, type and map as its own data', () => {
  polluted(Object.prototype, 'op', 'turn-into', () => {
    const { op: _verb, ...rest } = op();
    refuses(() => applyTurnInto(section(), rest), 'op');
  });
  polluted(Object.prototype, 'type', 'cards', () => {
    const { type: _type, ...rest } = op();
    refuses(() => applyTurnInto(section(), rest), 'type');
  });
  polluted(Object.prototype, 'map', { title: 'slots.title' }, () => {
    const { map: _map, ...rest } = op();
    // With no map the title is lost, so the stated ledger no longer matches.
    refuses(() => applyTurnInto(section(), rest), 'drops');
  });
});

test('the replace-block inverse restores only the block it carries', () => {
  polluted(Object.prototype, 'block', { id: 'b9', type: 'paragraph', text: 'forged' }, () => {
    refuses(() => applyTurnInto(section(), { op: 'replace-block', id: 'b9' }), 'id');
  });
  polluted(Object.prototype, 'type', 'paragraph', () => {
    refuses(() => applyTurnInto(section(), { op: 'replace-block', id: 'b9', block: { id: 'b9', text: 'x' } }), 'type');
  });
  polluted(Object.prototype, 'id', 'b9', () => {
    refuses(() => applyTurnInto(section(), { op: 'replace-block', id: 'b9', block: { type: 'paragraph' } }), 'id');
  });
});

test('a block reads its binding as its own data when it converts', () => {
  const bound = { id: 'b9', type: 'heading', heading: 'Hi', binding: { field: 'hero.title' } };
  const plain = { ...section(), blocks: [bound] };
  const keeps = { op: 'turn-into', id: 'b9', type: 'paragraph', map: { heading: 'text' }, drops: [] };
  polluted(Object.prototype, 'mode', 'media', () => {
    // The binding names no mode, so it carries into the paragraph; an inherited media mode would drop it.
    assert.deepEqual(applyTurnInto(plain, keeps).section.blocks[0], {
      id: 'b9', type: 'paragraph', text: 'Hi', binding: { field: 'hero.title' },
    });
  });
});

test('a hole in the block list is no block, whatever Array.prototype holds', () => {
  const holed = section();
  holed.blocks = [holed.blocks[0]];
  holed.blocks.length = 2;
  polluted(Array.prototype, 1, callout, () => {
    refuses(() => applyTurnInto(holed, op()), 'block');
  });
  polluted(Object.prototype, 'id', 'b9', () => {
    refuses(() => applyTurnInto(holed, op()), 'block');
  });
});

test('an op, section or block a proxy makes unreadable is refused, never thrown through', () => {
  for (const make of [revoked, () => throwing({}), () => throwing({}, new Error('trap'))]) {
    refuses(() => applyTurnInto(section(), make()), 'op');
    refuses(() => applyTurnInto(make(), op()), 'section');
    refuses(() => applyTurnInto({ ...section(), blocks: [make(), callout] }, op()), 'block');
    const block = { ...callout, extras: make() };
    refuses(() => applyTurnInto(section(), { op: 'replace-block', id: 'b9', block }), 'op');
    refuses(() => applyTurnInto(section(), { ...op(), map: make() }), 'map');
    refuses(() => applyTurnInto(section(), { ...op(), drops: make() }), 'drops');
    refuses(() => applyTurnInto(section(), { op: 'replace-block', id: 'b9', block: make() }), 'op');
  }
  // A list a proxy makes unreadable, and a revoked one, is the section's fault.
  for (const blocks of [revoked(), throwing([]), throwing([], new Error('trap'))]) {
    refuses(() => applyTurnInto({ ...section(), blocks }, op()), 'section');
  }
});

test('a throwing getter in the op or the converted block is refused, never run', () => {
  const getter = (target, key) => Object.defineProperty(target, key, {
    enumerable: true, get() { throw undefined; },
  });
  // The getter is never run, so the op has no type.
  refuses(() => applyTurnInto(section(), getter(op(), 'type')), 'type');
  const live = section();
  live.blocks[1] = getter({ ...callout }, 'subtitle');
  refuses(() => applyTurnInto(live, op()), 'block');
});

test('a conversion with own data still converts and inverts', () => {
  const input = section();
  const done = applyTurnInto(input, { ...op(), section: 's1', ifRev: '3' });
  assert.deepEqual(done.section, { ...section(), blocks: [section().blocks[0], turned] });
  assert.deepEqual(done.inverse, { op: 'replace-block', id: 'b9', block: callout, section: 's1', ifRev: '3' });
  assert.deepEqual(applyTurnInto(done.section, done.inverse).section, input);
});

test('a sparse ledger with an extra key is refused, never filled from Array.prototype', () => {
  const stated = [];
  stated[1] = 'title';
  Object.defineProperty(stated, 'extra', { value: 'x', enumerable: true });
  polluted(Array.prototype, 0, 'subtitle', () => {
    refuses(() => applyTurnInto(section(), { ...op(), map: {}, drops: stated }), 'drops');
  });
});

/** A block whose id reads `first` once, then `later`. @param {string} first @param {string} later */
function shifting(first, later) {
  let reads = 0;
  return new Proxy({ id: first, type: 'callout', title: 'Updates', subtitle: 'Details' }, {
    getOwnPropertyDescriptor(target, key) {
      const slot = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'id' && slot && reads++ ? { ...slot, value: later } : slot;
    },
  });
}

test('a block is read once: an id that changes between reads cannot swap the block', () => {
  const inverse = { op: 'replace-block', id: 'b9', block: shifting('b9', 'zz') };
  const restored = applyTurnInto(section(), inverse).section.blocks[1];
  assert.equal(restored.id, 'b9');
  refuses(() => applyTurnInto({ ...section(), blocks: [section().blocks[0], shifting('b9', 'zz')] }, op()), 'block');
});

test('the section is copied from its own data: no getter runs and no get trap answers', () => {
  let runs = 0;
  const getter = Object.defineProperty(section(), 'note', { enumerable: true, get() { runs++; return 'x'; } });
  refuses(() => applyTurnInto(getter, op()), 'section');
  assert.equal(runs, 0);
  const layout = { mode: 'stack' };
  const forged = new Proxy({ ...section(), layout }, {
    get: (target, key) => key === 'layout' ? 'forged' : Reflect.get(target, key),
  });
  assert.deepEqual(applyTurnInto(forged, op()).section.layout, layout);
});

/** A list whose length is an object: it coerces to `first` once, then to `later`, and counts each coercion.
 * @param {unknown[]} items @param {number} first @param {number} later */
function lying(items, first, later) {
  const coerced = { count: 0 };
  const length = { [Symbol.toPrimitive]: () => coerced.count++ ? later : first };
  const list = new Proxy(items, {
    getOwnPropertyDescriptor: (target, key) => key === 'length'
      ? { value: length, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(target, key),
  });
  return { list, coerced };
}

test('a list length that is not a safe integer is refused before any arithmetic', () => {
  const ledger = lying(['subtitle', 'title'], 2, 3);
  refuses(() => applyTurnInto(section(), { ...op(), map: {}, drops: ledger.list }), 'drops');
  assert.equal(ledger.coerced.count, 0);
  const blocks = lying(section().blocks, 2, 2 ** 32 - 1);
  refuses(() => applyTurnInto({ ...section(), blocks: blocks.list }, op()), 'section');
  assert.equal(blocks.coerced.count, 0);
});
