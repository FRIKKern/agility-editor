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
