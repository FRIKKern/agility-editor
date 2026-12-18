import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paletteContract, planTurnInto, previewTurnInto, TurnIntoPlanError } from './contracts.js';

/** Send runtime input through even when it fails the declared types. */
const plan = (block, type, map) => planTurnInto(/** @type {any} */ (block), type, map);
const preview = (block, type, map) => previewTurnInto(/** @type {any} */ (block), type, map);

/** @param {unknown} value @returns {PropertyDescriptor} */
const data = (value) => /** @type {PropertyDescriptor} */ (
  /** @type {unknown} */ ({ __proto__: null, value, writable: true, configurable: true }));
/** @param {PropertyDescriptor} slot @returns {PropertyDescriptor} */
const accessor = (slot) => /** @type {PropertyDescriptor} */ (
  /** @type {unknown} */ ({ __proto__: null, configurable: true, ...slot }));

/**
 * Runs `run` with `key` of `owner` planted as `slot`. The original descriptors are taken before the try, the plant is
 * made inside it, and both, Array.prototype.length included, are put back whatever happens.
 */
function planted(owner, key, slot, run) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  try {
    Object.defineProperty(owner, key, slot);
    return run();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
    Object.defineProperty(Array.prototype, 'length', length);
  }
}

/** What `run` threw, wrapped so a thrown undefined still counts, or null when nothing was thrown. */
function thrown(run) {
  try {
    run();
  } catch (error) {
    return { error };
  }
  return null;
}

/** @param {{ error: unknown } | null} caught @param {string} [code] */
function refused(caught, code) {
  assert.ok(caught && caught.error instanceof TurnIntoPlanError, `expected a TurnIntoPlanError, got ${caught?.error}`);
  if (code) assert.equal(/** @type {any} */ (caught.error).code, code);
}

const heading = () => ({ id: 'h1', type: 'heading', heading: 'Hi', level: 2 });
const toText = { heading: 'text' };

test('a type, binding mode or fallback that Object.prototype holds is no field of the block', () => {
  const untyped = planted(Object.prototype, 'type', data('heading'), () => thrown(() => plan({ id: 'b' }, 'text')));
  refused(untyped, 'type');
  const bound = { id: 'h1', type: 'heading', heading: 'Hi', binding: { field: 'hero.title' } };
  for (const [key, value] of [['mode', 'media'], ['fallback', 3]]) {
    const result = planted(Object.prototype, key, data(value), () => plan(bound, 'paragraph', toText));
    assert.deepEqual(result, { fields: { text: 'Hi', binding: { field: 'hero.title' } }, drops: [] }, String(key));
  }
});

test('a setter or get on Object.prototype or Array.prototype sees nothing the plan writes', () => {
  const seen = [];
  const setter = accessor({ get() {}, set(value) { seen.push(value); } });
  const text = planted(Object.prototype, 'text', setter, () => plan(heading(), 'paragraph', toText));
  assert.deepEqual(text, { fields: { text: 'Hi' }, drops: ['level'] });
  const callout = { id: 'c1', type: 'callout', title: 'Up', tone: 'info' };
  const slots = planted(Object.prototype, 'slots', setter, () => plan(callout, 'cards', { title: 'slots.title' }));
  assert.deepEqual(slots, { fields: { slots: { title: 'Up' } }, drops: ['tone'] });
  const drops = planted(Array.prototype, 0, setter, () => plan({ ...heading(), list: ['a'] }, 'paragraph', toText));
  assert.deepEqual(drops, { fields: { text: 'Hi' }, drops: ['level', 'list'] });
  assert.deepEqual(seen, []);
  const get = planted(Object.prototype, 'get', data(() => 'forged'), () => preview(heading(), 'paragraph', toText));
  assert.deepEqual([get.drops, get.ledger.kept, get.ledger.mapped], [['level'], ['heading'],
    [{ from: 'heading', to: 'text' }]]);
});

test('built-ins replaced after load change no plan, preview or palette lookup', () => {
  const block = { ...heading(), zeta: 1, alpha: [1] };
  const expected = plan(block, 'paragraph', toText), ledger = preview(block, 'paragraph', toText);
  assert.deepEqual(expected, { fields: { text: 'Hi' }, drops: ['alpha', 'level', 'zeta'] });
  const cases = [
    [String.prototype, 'split', () => ['forged']], [String.prototype, 'replaceAll', () => 'forged'],
    [RegExp.prototype, 'test', () => false], [Array.prototype, 'includes', () => false],
    [Array.prototype, 'sort', function () { return this; }], [Array.prototype, 'filter', () => []],
    [Array.prototype, 'map', () => []], [Array.prototype, 'some', () => true], [Object, 'entries', () => []],
    [Object, 'keys', () => []], [Object, 'hasOwn', () => true], [Object, 'getPrototypeOf', () => Array.prototype],
    [Object, 'getOwnPropertyDescriptor', () => undefined], [Object, 'freeze', (value) => value],
    [globalThis, 'structuredClone', () => ({ forged: true })], [globalThis, 'Set', class { has() { return true; } }],
    [Array.prototype, Symbol.iterator, function* () {}],
  ];
  for (const [owner, key, value] of cases) {
    const got = planted(owner, key, data(value), () => {
      const caught = thrown(() => [plan(block, 'paragraph', toText), preview(block, 'paragraph', toText),
        paletteContract('toString')]);
      return caught ?? { results: [plan(block, 'paragraph', toText), preview(block, 'paragraph', toText),
        paletteContract('toString')] };
    });
    assert.deepEqual(got, { results: [expected, ledger, undefined] }, String(key));
    const { ledger: frozen } = /** @type {any} */ (got.results[1]);
    assert.ok(Object.isFrozen(frozen) && Object.isFrozen(frozen.declared), String(key));
  }
});

test('a getter on the block, its binding, the map or a mapped value never runs', () => {
  let runs = 0;
  const getter = (value) => accessor({ enumerable: true, get: () => (runs++, value) });
  const typed = Object.defineProperty({ id: 'h1', heading: 'Hi' }, 'type', getter('heading'));
  refused(thrown(() => plan(typed, 'paragraph', toText)), 'type');
  const bound = Object.defineProperty({ id: 'p1', type: 'paragraph' }, 'binding', getter({ field: 'hero.title' }));
  assert.deepEqual(plan(bound, 'heading', {}), { fields: {}, drops: ['binding'] });
  const field = Object.defineProperty({}, 'field', getter('hero.title'));
  assert.deepEqual(plan({ id: 'p1', type: 'paragraph', binding: field }, 'heading', {}),
    { fields: {}, drops: ['binding'] });
  refused(thrown(() => plan(heading(), 'paragraph', Object.defineProperty({}, 'heading', getter('text')))), 'map');
  const content = [Object.defineProperty({}, 'text', getter('Hi'))];
  refused(thrown(() => plan({ ...heading(), content }, 'paragraph', { content: 'content' })));
  const item = Object.defineProperty([], 0, getter('Hi'));
  refused(thrown(() => plan({ ...heading(), content: item }, 'paragraph', { content: 'content' })));
  assert.equal(runs, 0);
});

test('a proxied block is described once per field through shared aliases, and never asked with get', () => {
  const traps = { __proto__: null };
  const count = (name) => { traps[name] = (traps[name] ?? 0) + 1; };
  const watched = (target, name) => new Proxy(target, {
    get(t, key, receiver) { count(`${name}.get.${String(key)}`); return Reflect.get(t, key, receiver); },
    getOwnPropertyDescriptor(t, key) {
      count(`${name}.${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { count(`${name}.keys`); return Reflect.ownKeys(t); },
    getPrototypeOf(t) { count(`${name}.proto`); return Reflect.getPrototypeOf(t); },
  });
  const shared = watched({ title: 'Up' }, 'shared');
  const block = watched({ id: 'c1', type: 'callout', a: shared, b: shared, tone: 'info' }, 'block');
  const map = { 'a.title': 'title', 'b.title': 'text', tone: 'tone' };
  assert.deepEqual(preview(block, 'callout', map).drops, []);
  assert.deepEqual(plan(block, 'callout', map), { fields: { title: 'Up', text: 'Up', tone: 'info' }, drops: [] });
  assert.equal(Object.keys(traps).some((name) => name.includes('.get.')), false, 'no get trap');
  assert.ok(Object.values(traps).every((calls) => calls === 2), JSON.stringify(traps));
});

test('a proxy that throws or is revoked is refused as a plan error, never thrown through', () => {
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const throwing = (value) => () => new Proxy({}, {
    get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
    getPrototypeOf() { throw value; },
  });
  for (const make of [revoked, throwing(undefined), throwing(new Error('trap'))]) {
    refused(thrown(() => plan(make(), 'paragraph', {})));
    refused(thrown(() => plan(heading(), 'paragraph', make())), 'map');
    refused(thrown(() => plan({ ...heading(), heading: make() }, 'paragraph', toText)));
    refused(thrown(() => plan({ ...heading(), binding: make() }, 'paragraph', {})));
    refused(thrown(() => preview({ ...heading(), extra: { deep: make() } }, 'paragraph', { 'extra.deep': 'text' })));
  }
});

test('an endless, too deep or too long value is refused; holes, cycles and shared values copy as before', () => {
  const endless = () => new Proxy({}, {
    ownKeys: () => ['next'],
    getOwnPropertyDescriptor: () => ({ value: endless(), enumerable: true, configurable: true }),
  });
  refused(thrown(() => plan({ ...heading(), content: endless() }, 'paragraph', { content: 'content' })));
  let deep = {};
  for (let at = 0; at < 600; at += 1) deep = { deep };
  refused(thrown(() => plan({ ...heading(), content: deep }, 'paragraph', { content: 'content' })));
  const long = new Array(65536).fill('x');
  refused(thrown(() => plan({ ...heading(), content: long }, 'paragraph', { content: 'content' })));
  const lying = new Proxy([], {
    getOwnPropertyDescriptor: (target, key) => key === 'length'
      ? { value: 2 ** 53, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(target, key),
  });
  refused(thrown(() => plan({ ...heading(), content: lying }, 'paragraph', { content: 'content' })));
  const word = { text: 'Hi' }, cycle = { word, again: word };
  cycle.self = cycle;
  const holed = [word, , word];
  Object.defineProperty(holed, 3, { value: 'hidden', enumerable: false });
  const { fields } = plan({ ...heading(), content: holed, text: cycle }, 'paragraph',
    { content: 'content', text: 'text' });
  const content = /** @type {any} */ (fields.content), text = /** @type {any} */ (fields.text);
  assert.deepEqual([content.length, 1 in content, 3 in content, content[0] === content[2]], [4, false, false, true]);
  assert.ok(text.self === text && text.word === text.again && text.word === content[0] && content[0] !== word);
});

test('built-ins replaced after load neither forge nor break the ledger: it lays out the plan\'s own drops', () => {
  const block = { ...heading(), zeta: 1 };
  const expected = plan(block, 'paragraph', toText), baseline = preview(block, 'paragraph', toText);
  assert.deepEqual(baseline.ledger.dropped, ['level', 'zeta']);
  const next = Object.getPrototypeOf([][Symbol.iterator]());
  const cases = [
    [Object, 'freeze', (value) => (Array.isArray(value) ? ['forged'] : value)],
    [Object, 'freeze', () => { throw new Error('freeze'); }],
    [next, 'next', () => ({ done: true, value: undefined })],
    [next, 'next', () => ({ done: false, value: 'forged' })],
    [Array.prototype, Symbol.iterator, function* () { yield 'forged'; }],
    [Array.prototype, Symbol.iterator, () => { throw new Error('iterator'); }],
  ];
  for (const [owner, key, value] of cases) {
    const got = planted(owner, key, data(value), () => {
      const caught = thrown(() => preview(block, 'paragraph', toText));
      return caught ?? { results: [preview(block, 'paragraph', toText), plan(block, 'paragraph', toText)] };
    });
    assert.deepEqual(got, { results: [baseline, expected] }, String(key));
    const { ledger } = /** @type {any} */ (got.results[0]);
    assert.deepEqual(ledger.dropped, ['level', 'zeta'], String(key));
    assert.ok(Object.isFrozen(ledger) && Object.isFrozen(ledger.dropped), String(key));
  }
});
