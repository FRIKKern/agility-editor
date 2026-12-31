import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { isMailbox } from './mail-address.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const getPrototypeOf = Object.getPrototypeOf;
const ArrayIterator = getPrototypeOf([][Symbol.iterator]());

/** Runs `body` with `keys` planted on `owner`, then puts back what they replaced. @param {any} owner
 * @param {Record<PropertyKey, unknown>} keys @param {() => void} body */
function planted(owner, keys, body) {
  // Indexed loops only: a planted iterator must not run in the harness either.
  const names = ownKeys(keys), before = names.map((name) => describe(owner, name));
  try {
    for (let i = 0; i < names.length; i++) {
      define(owner, names[i], { value: keys[names[i]], writable: true, configurable: true });
    }
    body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      delete owner[names[i]];
      if (before[i]) define(owner, names[i], before[i]);
    }
  }
}

/** Runs `body` with a setter and getter planted at `key` on `owner`, then puts back what was there.
 * @param {any} owner @param {PropertyKey} key @param {() => void} touched @param {() => void} body */
function accessor(owner, key, touched, body) {
  const before = describe(owner, key);
  try {
    define(owner, key, { get: () => { touched(); }, set: () => { touched(); }, configurable: true });
    body();
  } finally {
    delete owner[key];
    if (before) define(owner, key, before);
  }
}

const CASES = [
  ['editor@example.com', true], ['first.last+tag@mail.example.co', true], ["o'brien@example.no", true],
  ['a@b', true], [`${'l'.repeat(64)}@example.com`, true], [`a@${'d'.repeat(63)}.com`, true],
  ['', false], ['example.com', false], ['@example.com', false], ['editor@', false], ['a@b@c', false],
  ['.a@example.com', false], ['a.@example.com', false], ['a..b@example.com', false], ['a b@example.com', false],
  ['a@example..com', false], ['a@.example.com', false], ['a@example.com.', false], ['a@-example.com', false],
  ['a@example-.com', false], ['a@ex_ample.com', false], [`${'l'.repeat(65)}@example.com`, false],
  [`a@${'d'.repeat(64)}.com`, false], [`a@${'d.'.repeat(126)}com`, false], ['"quoted"@example.com', false],
  ['Name <a@example.com>', false], ['a@example.com\n', false],
];

/** @param {string} when */
function holds(when) {
  for (let i = 0; i < CASES.length; i++) {
    const input = CASES[i][0], output = CASES[i][1];
    equal(isMailbox(input), output, `${when}: ${JSON.stringify(input)}`);
  }
}

test('addresses pass and fail as before', () => holds('untouched'));

test('a replaced String, RegExp or Array member changes no answer and never runs', () => {
  let ran = 0;
  const thrower = () => { ran += 1; throw new Error('planted'); };
  const owners = [
    [String.prototype, { split: thrower, indexOf: thrower, slice: thrower, [Symbol.split]: thrower }],
    [RegExp.prototype, { exec: thrower, test: thrower, [Symbol.split]: thrower, [Symbol.match]: thrower }],
    [Array.prototype, { every: thrower, some: thrower, [Symbol.iterator]: thrower }],
    [ArrayIterator, { next: thrower }],
  ];
  for (const [owner, keys] of owners) {
    planted(owner, /** @type {Record<PropertyKey, unknown>} */ (keys), () => holds(`planted ${ownKeys(keys).length}`));
  }
  equal(ran, 0);
});

test('a replaced Reflect.apply after load changes no answer and never runs', () => {
  let ran = 0;
  planted(Reflect, { apply: () => { ran += 1; throw new Error('planted'); } }, () => holds('Reflect.apply'));
  equal(ran, 0);
});

test('an index or name planted on a prototype never supplies a part of an address', () => {
  let touched = 0;
  const touch = () => { touched += 1; };
  accessor(Array.prototype, '0', touch, () => {
    accessor(Array.prototype, '1', touch, () => {
      accessor(Array.prototype, '2', touch, () => {
        planted(Object.prototype, { local: 'a', domain: 'example.com', length: 0, index: 0 }, () => holds('planted'));
      });
    });
  });
  equal(touched, 0);
});

test('a value that is not a string is no mailbox, and none of it is read or coerced', () => {
  let ran = 0;
  const trap = () => { ran += 1; throw new Error('trap'); };
  const hostile = new Proxy({}, {
    get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap, apply: trap,
  });
  const coerced = { split: trap, length: 3, toString: trap, valueOf: trap, [Symbol.toPrimitive]: trap };
  const getters = {};
  for (const key of ['split', 'length', 'indexOf', 'slice']) define(getters, key, { get: trap });
  const boxed = Object('a@example.com');
  const values = [hostile, coerced, getters, boxed, ['a@example.com'], 5, null, undefined, true, Symbol('s'), 1n];
  for (const value of values) equal(isMailbox(value), false);
  equal(ran, 0);
});

test('an address far over the length cap is refused without being scanned', () => {
  equal(isMailbox(`a@${'b'.repeat(100000)}.com`), false);
  equal(isMailbox(`${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`), true);
  equal(isMailbox(`${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(62)}`), false);
});
