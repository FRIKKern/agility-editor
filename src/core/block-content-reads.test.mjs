import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOUND_BLOCK } from '../ops/remove-block.js';
import {
  blockDeleteLock, blockEditLabel, blockKey, fieldIssue, fieldSource, patchSet, slotKey,
} from './block-content.js';

const heading = { type: 'heading', id: 'h', heading: 'Harbour notes', level: 2 };
const callout = { type: 'callout', id: 'c', slots: { title: 'T', body: 'B' } };
const READ = 'Block content cannot read this record.';

/** Runs `run` with `key` planted on `owner` as own data, then puts back what was there. */
function planted(owner, key, value, run) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { value, writable: true, enumerable: false, configurable: true });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

/** An enumerable getter on `record` that counts its runs. */
function getter(record, key, value, runs) {
  return Object.defineProperty(record, key, { get: () => (runs.count++, value), enumerable: true });
}

test('a name Object.prototype carries is no field and no change', () => {
  assert.equal(fieldIssue('constructor', ''), '');
  assert.equal(fieldIssue('toString', ' '), '');
  assert.equal(blockEditLabel(heading, { constructor: 'x' }), 'Edited Heading “Harbour notes”');
  assert.equal(blockEditLabel(heading, { toString: 'x', href: '#a' }), 'Edited Heading “Harbour notes”');
});

test('values planted on Object.prototype never lock, bind or pick a key', () => {
  assert.equal(planted(Object.prototype, 'readOnly', true, () => blockDeleteLock(heading, {})), '');
  assert.equal(planted(Object.prototype, 'onlyBlock', true, () => blockDeleteLock(heading)), '');
  assert.equal(planted(Object.prototype, 'binding', { field: 'x' }, () => blockDeleteLock(heading, {})), '');
  assert.equal(blockDeleteLock({ ...heading, binding: { field: 'x' } }, {}), BOUND_BLOCK);
  assert.deepEqual(planted(Object.prototype, 'text', 'planted',
    () => patchSet({ type: 'callout', id: 'c', content: 'B' }, 'body', 'v')), { content: 'v' });
  assert.equal(planted(Object.prototype, 'level', 5, () => fieldSource({ type: 'heading', id: 'h' }, 'level')), '2');
  for (const key of ['readOnly', 'onlyBlock', 'binding', 'text', 'level']) {
    assert.equal(Object.hasOwn(Object.prototype, key), false);
  }
});

test('getters are never run: not in options, a set, a block or its slots', () => {
  const runs = { count: 0 };
  assert.equal(blockDeleteLock(heading, getter({}, 'readOnly', true, runs)), '');
  assert.equal(blockEditLabel(heading, getter({ href: '#a' }, 'level', 3, runs)),
    'Changed the link of Heading “Harbour notes”');
  const slots = getter({ body: 'B' }, 'title', 'T', runs);
  assert.deepEqual(patchSet({ type: 'callout', id: 'c', slots }, 'body', 'v'), { slots: { body: 'v' } });
  assert.equal(fieldSource(getter({ type: 'heading', id: 'h' }, 'level', 4, runs), 'level'), '2');
  const shaped = { type: 'heading', id: 'h', level: { toString: () => (runs.count++, '3') } };
  assert.equal(fieldSource(shaped, 'level'), '');
  assert.equal(runs.count, 0);
});

test('replaced built-ins steer no answer', () => {
  const saved = {
    trim: String.prototype.trim, test: RegExp.prototype.test, has: Set.prototype.has,
    join: Array.prototype.join, apply: Reflect.apply, isInteger: Number.isInteger,
  };
  try {
    String.prototype.trim = () => 'filled';
    RegExp.prototype.test = () => true;
    Set.prototype.has = () => false;
    Array.prototype.join = () => 'joined';
    Number.isInteger = () => true;
    Reflect.apply = () => { throw new Error('apply'); };
    assert.equal(fieldIssue('heading', '  '), 'Heading cannot be empty.');
    assert.equal(fieldIssue('level', '9'), 'Level must be 1 to 6.');
    assert.equal(fieldIssue('href', 'www.example.org'), 'Add https:// to the start of the address.');
    assert.equal(blockKey(callout, 'body'), 'slots.body');
    assert.equal(slotKey({ type: 'quote', id: 'q', text: 'a' }, 'quote'), 'text');
  } finally {
    String.prototype.trim = saved.trim;
    RegExp.prototype.test = saved.test;
    Set.prototype.has = saved.has;
    Array.prototype.join = saved.join;
    Number.isInteger = saved.isInteger;
    Reflect.apply = saved.apply;
  }
  assert.equal(String.prototype.trim, saved.trim);
  assert.equal(Array.prototype.join, saved.join);
  assert.equal(Reflect.apply, saved.apply);
});

test('a replaced Array.prototype.join never names the changes', () => {
  const join = Array.prototype.join;
  try {
    Array.prototype.join = () => 'joined';
    assert.equal(blockEditLabel(heading, { href: '#a', alt: 'x', src: '/a.png' }),
      'Changed the link, alt text and image of Heading “Harbour notes”');
  } finally {
    Array.prototype.join = join;
  }
  assert.equal(Array.prototype.join, join);
});

test('Array.prototype methods and setters, replaced or planted, never shape a label or a copy', () => {
  const seen = [];
  const trap = { set(value) { seen.push(value); }, configurable: true };
  const array0 = Object.getOwnPropertyDescriptor(Array.prototype, '0');
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const title = Object.getOwnPropertyDescriptor(Object.prototype, 'title');
  const at = Array.prototype.at;
  try {
    Object.defineProperty(Array.prototype, '0', trap);
    Object.defineProperty(Object.prototype, 'title', trap);
    Array.prototype.at = () => 'planted';
    assert.deepEqual(patchSet(callout, 'body', 'v'), { slots: { title: 'T', body: 'v' } });
    assert.equal(blockEditLabel(heading, { href: '#a', level: 3 }),
      'Changed the link and level of Heading “Harbour notes”');
  } finally {
    if (array0) Object.defineProperty(Array.prototype, '0', array0);
    else delete Array.prototype[0];
    Array.prototype.at = at;
    Object.defineProperty(Array.prototype, 'length', length);
    if (title) Object.defineProperty(Object.prototype, 'title', title);
    else delete (/** @type {any} */ (Object.prototype)).title;
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(Array.prototype, 'length'), length);
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
  assert.equal(Array.prototype.at, at);
  assert.deepEqual(Object.getOwnPropertyDescriptor(Object.prototype, 'title'), title);
  assert.deepEqual(seen, []);
});

test('a hostile or revoked proxy is refused with a fresh TypeError', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const Original = TypeError;
  const refused = (error) => error instanceof Original && error.constructor === Original && error.message === READ;
  const fake = function FakeTypeError() {};
  try {
    globalThis.TypeError = /** @type {any} */ (fake);
    assert.throws(() => blockDeleteLock(/** @type {any} */ (proxy), {}), refused);
    assert.throws(() => blockDeleteLock(heading, throwing), refused);
    assert.throws(() => blockEditLabel(heading, throwing), refused);
  } finally {
    globalThis.TypeError = Original;
  }
  assert.equal(globalThis.TypeError, Original);
});

test('words that are not a string are refused before any built-in runs', () => {
  const runs = { count: 0 };
  const words = { toString: () => (runs.count++, '3'), valueOf: () => (runs.count++, 3) };
  const refused = { name: 'TypeError', message: 'Block content needs a field’s words as a string.' };
  assert.throws(() => fieldIssue('level', /** @type {any} */ (words)), refused);
  assert.throws(() => fieldIssue('heading', /** @type {any} */ (undefined)), refused);
  assert.equal(runs.count, 0);
});

test('helpers that pick a body key get own data only: no inherited or getter text, no slot getter', () => {
  const runs = { count: 0 };
  const slotsBody = { slots: { title: 'T', body: 'v' } };
  assert.deepEqual(planted(Object.prototype, 'text', 'x', () => patchSet(callout, 'body', 'v')), slotsBody);
  assert.equal(planted(Object.prototype, 'text', 'x', () => blockKey(callout, 'body')), 'slots.body');
  assert.deepEqual(patchSet(getter({ ...callout }, 'text', 'G', runs), 'body', 'v'), slotsBody);
  assert.equal(blockKey(getter({ ...callout }, 'text', 'G', runs), 'body'), 'slots.body');
  const slots = getter({ title: 'T' }, 'body', 'B', runs);
  assert.equal(blockKey({ type: 'callout', id: 'c', slots }, 'body'), 'text');
  assert.equal(runs.count, 0);
});

test('fieldSource hands its helpers own data: a get trap or getter never runs, a hidden read is refused', () => {
  const runs = { count: 0 };
  const getTrap = { get() { runs.count++; throw new Error('trap'); } };
  assert.equal(fieldSource(new Proxy({ type: 'heading', id: 'h', level: 3 }, getTrap), 'level'), '3');
  assert.equal(fieldSource(new Proxy({ type: 'heading', id: 'h', heading: 'Harbour' }, getTrap), 'heading'),
    'Harbour');
  assert.equal(fieldSource(getter({ type: 'heading', id: 'h' }, 'heading', 'G', runs), 'heading'), '');
  assert.equal(runs.count, 0);
  const hidden = new Proxy({ type: 'heading', id: 'h' }, { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const refused = { name: 'TypeError', message: READ };
  for (const read of [() => fieldSource(hidden, 'level'), () => blockKey(hidden, 'body'),
    () => slotKey(hidden, 'href'), () => patchSet(hidden, 'body', 'v')]) {
    assert.throws(read, refused);
  }
});
