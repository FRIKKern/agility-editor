import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateTasteTranslation } from './taste-translate.js';
import { DEPTH, STEPS } from './taste-translate-read.js';

/** @typedef {Record<PropertyKey, unknown>} Data */
/** @returns {{ source: Data & { blocks: Data[] }, candidate: Data & { blocks: Data[] } }} */
const pair = () => ({
  source: { boundFieldRefs: ['n'], schema: { fields: [{ name: 'n', type: 'number' }] },
    blocks: [{ id: 'a', type: 'heading', level: 1, heading: 'Hello  there', priority: 'primary', keepTogether: true,
      layout: { mode: 'row' }, blocks: [{ id: 'b', type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }] },
  candidate: { surface: 'mail', boundFieldRefs: ['n'], adaptations: [{ blockId: 'a', kind: 'stack', reason: 'Fit.' },
    { blockId: 'b', kind: 'plain-text', reason: 'Text.' }],
    blocks: [{ id: 'a', type: 'heading', level: 1, heading: 'Hello there', priority: 'primary', keepTogether: true,
      layout: { mode: 'stack' }, blocks: [{ id: 'b', type: 'paragraph', text: 'Hi' }] }] },
});
const OK = { ok: true, violations: [] };
const codes = (result) => result.violations.map((v) => `${v.code}@${v.path}`);
/** A chain of `n` records ending in 0. */
const chain = (n) => {
  let value = /** @type {unknown} */ (0);
  for (let i = 0; i < n; i++) value = { next: value };
  return value;
};

test('the valid pair holds', () => {
  const { source, candidate } = pair();
  assert.deepEqual(evaluateTasteTranslation(source, candidate, 'mail'), OK);
});

test('a value at the depth limit reads; one level more is a read-limit violation', () => {
  // The source is depth 0, its blocks 1, the block 2 and its note 3.
  const { source, candidate } = pair();
  source.blocks[0].note = chain(DEPTH - 3);
  assert.deepEqual(evaluateTasteTranslation(source, candidate, 'mail'), OK);
  source.blocks[0].note = chain(DEPTH - 2);
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['read-limit@source']);
});

test('a wide list stops at the budget before a later proxy trap fires', () => {
  let calls = 0;
  const late = new Proxy({}, { ownKeys() { calls++; return []; } });
  const { source, candidate } = pair();
  source.blocks[0].note = new Array(STEPS).fill(0);
  source.blocks[0].late = late;
  const result = evaluateTasteTranslation(source, candidate, 'mail');
  assert.deepEqual(codes(result), ['read-limit@source']);
  assert.match(result.violations[0].message, /over \d+ reads/);
  assert.equal(calls, 0);
});

test('shared objects cost what they expand to, so a doubling DAG stops at the budget', () => {
  /** @type {Data} */ let shared = { text: 'x' };
  for (let i = 0; i < 40; i++) shared = { left: shared, right: shared };
  const { source, candidate } = pair();
  candidate.blocks[0].children = [shared];
  const started = Date.now();
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['read-limit@candidate']);
  assert.ok(Date.now() - started < 5000);
});

test('the check walks over a shared object charge the same budget', () => {
  // About a third of the budget to read once; the copy walks of both sides then push past it.
  /** @type {Data} */ let shared = { text: 'x' };
  for (let i = 0; i < 13; i++) shared = { child: shared, items: shared };
  const { source, candidate } = pair();
  source.blocks[0].children = [shared];
  candidate.blocks[0].children = [shared];
  const result = evaluateTasteTranslation(source, candidate, 'mail');
  assert.deepEqual(codes(result), ['read-limit@translation']);
});

test('getters planted on Object.prototype and Array.prototype never run', () => {
  const keys = ['schema', 'fields', 'sourceSchema', 'binding', 'boundFieldRefs', 'mode', 'type', 'kind', 'surface',
    'adaptations', 'blocks', 'value', 'get', 'set', 'heading', 'text', 'content', 'priority', 'constructor'];
  let ran = 0;
  const planted = [];
  const plant = (target, key) => {
    planted.push([target, key, Object.getOwnPropertyDescriptor(target, key)]);
    Object.defineProperty(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, configurable: true,
      get() { ran++; }, set() { ran++; } }));
  };
  for (const key of keys) plant(Object.prototype, key);
  for (let i = 0; i < 4; i++) plant(Array.prototype, `${i}`);
  plant(Object.prototype, '0');
  let result;
  try {
    const { source, candidate } = pair();
    result = evaluateTasteTranslation(source, candidate, 'mail');
  } finally {
    for (let i = planted.length - 1; i >= 0; i--) {
      const [target, key, slot] = planted[i];
      if (slot) Object.defineProperty(target, key, { __proto__: null, ...slot });
      else delete target[key];
    }
  }
  assert.equal(ran, 0);
  assert.deepEqual(result, OK);
});

// Bindings are left out here: bindingFinding in model/binding.js reads with its own built-ins.
test('replacing built-ins after load changes nothing', () => {
  /** @type {[Data, PropertyKey][]} */ const swaps = /** @type {never} */ ([[RegExp.prototype, 'exec'],
    [RegExp.prototype, 'test'], [RegExp.prototype, Symbol.replace],
    [String.prototype, 'replace'], [String.prototype, 'trim'], [String.prototype, 'includes'],
    [String.prototype, 'indexOf'], [String.prototype, 'slice'], [Array.prototype, 'push'], [Array.prototype, 'map'],
    [Array.prototype, 'flatMap'], [Array.prototype, 'every'], [Array.prototype, 'sort'], [Array.prototype, 'includes'],
    [Array.prototype, Symbol.iterator], [Array, 'isArray'], [Object, 'keys'], [Object, 'hasOwn'],
    [Object, 'defineProperty'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [Number, 'isInteger'],
    [Number, 'isFinite'], [Map.prototype, 'get'], [Map.prototype, 'set'], [WeakMap.prototype, 'get'],
    [WeakMap.prototype, 'set']]);
  const saved = swaps.map(([target, key]) => target[key]);
  let ran = 0, before, after, broken;
  const { source, candidate } = pair();
  for (const doc of [source, candidate]) delete doc.boundFieldRefs;
  before = evaluateTasteTranslation(source, candidate, 'mail');
  candidate.blocks[0].heading = 'Gone';
  broken = evaluateTasteTranslation(source, candidate, 'mail');
  candidate.blocks[0].heading = 'Hello there';
  try {
    for (let i = 0; i < swaps.length; i++) {
      swaps[i][0][swaps[i][1]] = function planted() { ran++; throw new Error('planted'); };
    }
    after = evaluateTasteTranslation(source, candidate, 'mail');
    candidate.blocks[0].heading = 'Gone';
    broken = [broken, evaluateTasteTranslation(source, candidate, 'mail')];
  } finally {
    for (let i = 0; i < swaps.length; i++) swaps[i][0][swaps[i][1]] = saved[i];
  }
  assert.equal(ran, 0);
  assert.deepEqual(after, before);
  assert.deepEqual(broken[1], broken[0]);
  assert.equal(broken[1].ok, false);
});
