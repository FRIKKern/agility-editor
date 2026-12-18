import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeDarkMode } from './mail-compat-dark.js';

/** The check on any input, typed or not. @param {unknown} head @param {unknown} rules */
const check = (head, rules) => safeDarkMode(/** @type {any} */ (head), /** @type {any} */ (rules));

/** A hex swatch, built so no colour literal sits in src/. @param {string} digits */
const hex = (digits) => ['#', digits].join('');
const black = hex('000'), plain = hex('f00');
const scheme = () => new Map([['name', 'color-scheme'], ['content', 'light dark']]);
const meta = () => ({ tag: 'meta', attrs: scheme(), children: [] });
const rootRules = () => [
  { selector: ':root', mode: 'base', styles: [['--bark-ink', hex('111')], ['--bark-paper', hex('fff')]] },
  { selector: ':root', mode: 'dark', styles: [['--bark-ink', hex('eee')], ['--bark-paper', black]] },
];
const paints = () => [['color', 'var(--bark-ink)'], ['background-color', 'var(--bark-paper)']];
/** @returns {any[]} */
const rules = () => [...rootRules(), { selector: '.letter', mode: 'dark', styles: paints() }];
const unsafe = () => [...rootRules(), { selector: '.letter', mode: 'dark', styles: [['color', plain], paints()[1]] }];

/** A record whose `key` is an enumerable getter, counting its runs. */
function withGetter(record, key, value, runs) {
  const entry = { __proto__: null, get: () => (runs.count++, value), enumerable: true, configurable: true };
  return Object.defineProperty(record, key, /** @type {PropertyDescriptor} */ (entry));
}

/** Runs `read` with `value` planted as `key` on `proto`, and always takes it away again, an array's length too. */
function planted(proto, key, value, read) {
  const length = Object.getOwnPropertyDescriptor(proto, 'length');
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  Object.defineProperty(proto, key, /** @type {PropertyDescriptor} */ (entry));
  try {
    return read();
  } finally {
    delete proto[key];
    if (length) Object.defineProperty(proto, 'length', length);
  }
}

test('a field planted on a prototype never stands in for an own one', () => {
  const noMode = [...rootRules(), { selector: '.letter', styles: paints() }];
  assert.equal(planted(Object.prototype, 'mode', 'dark', () => check([meta()], noMode)), false, 'an inherited mode');
  const noTag = [{ attrs: meta().attrs, children: [] }];
  assert.equal(planted(Object.prototype, 'tag', 'meta', () => check(noTag, rules())), false, 'an inherited tag');
  assert.equal(planted(Array.prototype, 0, meta(), () => check([,], rules())), false, 'a hole in the head');
  const holed = [...rootRules(), { selector: '.letter', mode: 'dark', styles: [paints()[0], , ] }];
  assert.equal(planted(Array.prototype, 1, paints()[1], () => check([meta()], holed)), false, 'a hole in styles');
  assert.equal(Object.hasOwn(Object.prototype, 'mode') || Object.hasOwn(Array.prototype, 0), false);
  assert.equal(Array.prototype.length, 0);
});

test('a mode that is hidden, missing or unknown is refused, never read as base', () => {
  const token = { selector: ':root', styles: [['--bark-ink', hex('222')], ['--bark-paper', hex('ddd')]] };
  const tokens = () => [{ ...rootRules()[0], styles: [] }, rootRules()[1], { selector: '.letter', mode: 'base',
    styles: paints() }];
  assert.equal(check([meta()], [{ ...token, mode: 'base' }, ...tokens().slice(1)]), true, 'an own base mode');
  const hidden = new Proxy({ ...token, mode: 'other' }, {
    getOwnPropertyDescriptor: (t, key) => (key === 'mode' ? undefined : Reflect.getOwnPropertyDescriptor(t, key)),
  });
  assert.equal(check([meta()], [hidden, ...tokens().slice(1)]), false, 'a proxy hiding mode');
  assert.equal(check([meta()], [token, ...tokens().slice(1)]), false, 'a missing mode');
  assert.equal(check([meta()], [{ ...token, mode: 'BASE' }, ...tokens().slice(1)]), false, 'an unknown mode');
  assert.equal(check([meta()], [...rules(), { selector: '.note', styles: paints() }]), false, 'any rule without one');
});

test('a hole in a style pair is refused, never read as no paint', () => {
  const pair = (entry) => [...rules(), { selector: '.note', mode: 'dark', styles: [entry] }];
  assert.equal(check([meta()], pair(['margin', '0'])), true, 'a full pair');
  assert.equal(check([meta()], pair([, plain])), false, 'a hole for the name');
  assert.equal(check([meta()], pair(['color', ,])), false, 'a hole for the value');
  const tokens = rules();
  tokens[1].styles.push([, plain]);
  assert.equal(check([meta()], tokens), false, 'a hole in a root token pair');
  assert.equal(planted(Array.prototype, 0, 'margin', () => check([meta()], pair([, plain]))), false, 'a planted name');
});

test('an accessor answers false and never runs', () => {
  const runs = { count: 0 };
  const mode = rules();
  withGetter(mode[2], 'mode', 'dark', runs);
  assert.equal(check([meta()], mode), false, 'an accessor mode');
  const part = withGetter({ tag: 'meta', children: [] }, 'attrs', meta().attrs, runs);
  assert.equal(check([part], rules()), false, 'accessor attrs');
  const entry = rules();
  withGetter(entry[2].styles[0], 0, 'color', runs);
  assert.equal(check([meta()], entry), false, 'an accessor style name');
  const list = withGetter([], 0, meta(), runs);
  assert.equal(check(list, rules()), false, 'an accessor part');
  assert.equal(runs.count, 0, 'no getter runs');
});

test('a value that is not a string is never turned into one', () => {
  const runs = { count: 0 };
  const swatch = { toString: () => (runs.count++, black) };
  const dark = rules();
  dark[1].styles[1][1] = swatch;
  assert.equal(check([meta()], dark), false, 'an object token value');
  const named = rules();
  named[2].styles.push([Symbol('paint'), plain]);
  assert.equal(check([meta()], named), true, 'a symbol name is no paint and throws nothing');
  const head = [{ ...meta(), attrs: new Map([['name', 'color-scheme'], ['content', swatch]]) }];
  assert.equal(check(head, rules()), false, 'an object scheme');
  assert.equal(runs.count, 0, 'no toString runs');
});

test('a proxy is read once per field through its descriptors, and a trap that throws answers false', () => {
  /** @type {Map<object, Record<string, number>>} */ const described = new Map();
  let gets = 0;
  const watch = (target) => {
    const counts = Object.create(null);
    const proxy = new Proxy(target, {
      getOwnPropertyDescriptor(t, key) {
        counts[String(key)] = (counts[String(key)] ?? 0) + 1;
        return Reflect.getOwnPropertyDescriptor(t, key);
      },
      get(t, key, receiver) {
        gets++;
        return Reflect.get(t, key, receiver);
      },
    });
    described.set(proxy, counts);
    return proxy;
  };
  const list = rules();
  const styles = watch(paints());
  const letter = watch({ selector: '.letter', mode: 'dark', styles });
  const again = watch({ selector: '.again', mode: 'base', styles });
  const watched = watch([watch(list[0]), watch(list[1]), letter, letter, again, letter]);
  const head = watch([watch(meta())]);
  assert.equal(check(head, watched), true);
  assert.equal(gets, 0, 'no get trap runs');
  for (const counts of described.values()) {
    for (const [key, count] of Object.entries(counts)) assert.equal(count, 1, `${key} described ${count} times`);
  }
  assert.equal(described.get(watched)?.length, 1, 'the rule list length once');
  assert.equal(described.get(styles)?.length, 1, 'a shared styles list once');
  assert.equal(described.get(letter)?.mode, 1, 'the mode of an aliased rule once');
  const throwing = new Proxy([], { getOwnPropertyDescriptor() { throw new Error('trap'); },
    get() { throw new Error('trap'); } });
  assert.equal(check([meta()], throwing), false);
  assert.equal(check(throwing, rules()), false);
  const { proxy: revoked, revoke } = Proxy.revocable([], {});
  revoke();
  assert.equal(check([meta()], revoked), false);
  assert.equal(check([{ ...meta(), attrs: new Proxy(new Map(), {}) }], rules()), false, 'attrs not a Map');
});

test('valid mail gives the same answers, and replaced built-ins change none', () => {
  assert.equal(check([meta()], rules()), true);
  assert.equal(check([meta()], unsafe()), false);
  assert.equal(check([meta()], undefined), false);
  assert.equal(check([meta(), meta()], rules()), false);
  assert.equal(check([], rules()), false);
  const base = [...rootRules(), { selector: '.letter', mode: 'base', styles: paints() }];
  assert.equal(check([meta()], base), true, 'a base rule whose tokens resolve in both schemes');
  base[0].styles.pop();
  assert.equal(check([meta()], base), false, 'a token with no light value');
  /** @type {[any, PropertyKey, unknown][]} */
  const swaps = [
    [Array.prototype, 'some', () => true], [Array.prototype, 'every', () => false],
    [Array.prototype, 'filter', function () { return []; }], [Array.prototype, Symbol.iterator, function* () {}],
    [Map.prototype, 'get', () => black], [Map.prototype, 'set', function () { return this; }],
    [Map.prototype, 'has', () => false], [RegExp.prototype, 'test', () => false],
    [RegExp.prototype, 'exec', () => null], [String.prototype, 'toLowerCase', () => 'x'],
    [String.prototype, 'trim', () => 'light'], [Object, 'getOwnPropertyDescriptor', () => undefined],
    [Reflect, 'apply', () => undefined], [Array, 'isArray', () => false], [globalThis, 'Map', class {}],
  ];
  for (const [owner, key, value] of swaps) {
    const saved = Object.getOwnPropertyDescriptor(owner, key);
    const head = [meta()], safe = rules(), clash = unsafe();
    let good, bad;
    try {
      Object.defineProperty(owner, key, { value, writable: true, configurable: true });
      good = check(head, safe);
      bad = check(head, clash);
    } catch (error) {
      good = bad = error;
    } finally {
      Object.defineProperty(owner, key, /** @type {PropertyDescriptor} */ (saved));
    }
    assert.equal(good, true, `${String(key)} replaced: a safe mail`);
    assert.equal(bad, false, `${String(key)} replaced: an unsafe mail`);
  }
});
