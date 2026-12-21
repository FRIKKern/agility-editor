import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateTasteTranslation, translateWithTasteOrFallback } from './taste-translate.js';

/** @typedef {Record<PropertyKey, unknown>} Data */
/** @returns {{ source: Data & { blocks: Data[] }, candidate: Data & { blocks: Data[], adaptations: Data[] } }} */
const pair = () => ({
  source: { blocks: [{ id: 'a', type: 'heading', level: 1, heading: 'Hello there', layout: { mode: 'row' } }] },
  candidate: { surface: 'mail', adaptations: [{ blockId: 'a', kind: 'stack', reason: 'Fit the width.' }],
    blocks: [{ id: 'a', type: 'heading', level: 1, heading: 'Hello there', layout: { mode: 'stack' } }] },
});
const OK = { ok: true, violations: [] };
const codes = (result) => result.violations.map((v) => `${v.code}@${v.path}`);

/** A proxy over `target` that counts every trap. */
function counted(target, counts = { n: 0 }) {
  const handler = new Proxy({}, { get: (_, name) => (...args) => { counts.n++; return Reflect[name](...args); } });
  return { proxy: new Proxy(target, handler), counts };
}

test('a valid pair reads the same as before', () => {
  const { source, candidate } = pair();
  assert.deepEqual(evaluateTasteTranslation(source, candidate, 'mail'), OK);
});

test('a getter anywhere is refused and never runs', () => {
  let ran = 0;
  const { source, candidate } = pair();
  Object.defineProperty(candidate.blocks[0], 'heading', { get: () => { ran++; return 'Hello there'; },
    enumerable: true });
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['unreadable-input@candidate']);
  const hidden = pair();
  Object.defineProperty(hidden.source, 'secret', { get: () => { ran++; } });
  hidden.source[Symbol('s')] = undefined;
  Object.defineProperty(hidden.source, Symbol('t'), { get: () => { ran++; } });
  assert.deepEqual(codes(evaluateTasteTranslation(hidden.source, hidden.candidate, 'mail')),
    ['unreadable-input@source']);
  assert.equal(ran, 0);
});

test('non-enumerable data is read as before; Symbol data is visited and cycles through it are refused', () => {
  const { source, candidate } = pair();
  for (const block of [source.blocks[0], candidate.blocks[0]])
    Object.defineProperty(block, 'id', { value: 'a', enumerable: false });
  candidate[Symbol('note')] = { fine: true };
  assert.deepEqual(evaluateTasteTranslation(source, candidate, 'mail'), OK);
  /** @type {Data} */ const loop = {};
  loop[Symbol('self')] = loop;
  Object.defineProperty(candidate, 'hidden', { value: loop, enumerable: false });
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['unreadable-input@candidate']);
});

test('one reader meets a failing proxy twice and its trap runs once', () => {
  let calls = 0;
  const bad = new Proxy({}, { ownKeys() { calls++; throw new Error('trap'); } });
  const { source, candidate } = pair();
  source.blocks[0].layout = bad;
  candidate.blocks[0].layout = bad;
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail', { sourceSchema: bad })),
    ['unreadable-input@source', 'unreadable-input@candidate', 'unreadable-input@opts']);
  assert.equal(calls, 1);
});

test('a proxy revoked after its first read stays what it read as', () => {
  const { source, candidate } = pair();
  source.blocks[0].layout = { mode: 'stack' };
  source.blocks[0].presentation = { mode: 'stack' };
  const { proxy, revoke } = Proxy.revocable({ mode: 'stack' }, {
    getOwnPropertyDescriptor(target, key) {
      const slot = Reflect.getOwnPropertyDescriptor(target, key);
      revoke();
      return slot;
    },
  });
  candidate.blocks[0].layout = proxy;
  candidate.blocks[0].presentation = proxy;
  candidate.adaptations = [];
  assert.deepEqual(evaluateTasteTranslation(source, candidate, 'mail'), OK);
});

test('callables, callable proxies and a proxied surface are refused or left unread before a trap fires', () => {
  const { proxy, counts } = counted(function block() {});
  const { source, candidate } = pair();
  candidate.blocks[0].layout = proxy;
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['unreadable-input@candidate']);
  const surface = counted({}, counts).proxy;
  assert.deepEqual(codes(evaluateTasteTranslation(pair().source, { ...pair().candidate, surface: 'x' }, surface)),
    ['unsupported-surface@targetSurface', 'surface-mismatch@candidate.surface']);
  assert.equal(counts.n, 0);
  assert.deepEqual(codes(evaluateTasteTranslation(() => {}, candidate, 'mail')).slice(0, 1),
    ['unreadable-input@source']);
});

test('sparse, padded, Symbol-keyed and lying lists and cycles are refused', () => {
  /** @type {unknown[]} */
  const lists = [[, 1], Object.assign([1], { extra: 2 }), Object.assign([1], { [Symbol('s')]: 2 })];
  lists.push(new Proxy([1, 2], { getOwnPropertyDescriptor: (target, key) => key === 'length'
    ? { value: 5, writable: true, enumerable: false, configurable: false }
    : Reflect.getOwnPropertyDescriptor(target, key) }));
  /** @type {Data} */ const cycle = { id: 'loop' };
  cycle.self = cycle;
  lists.push([cycle]);
  for (const list of lists) {
    const { source, candidate } = pair();
    source.blocks[0].notes = list;
    assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['unreadable-input@source']);
  }
  const { source, candidate } = pair();
  const blocks = [...candidate.blocks];
  blocks.push(/** @type {never} */ (blocks));
  candidate.blocks = blocks;
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['unreadable-input@candidate']);
});

test('the fallback runs on unreadable input, with the caller\'s own objects', () => {
  const { source, candidate } = pair();
  Object.defineProperty(candidate, 'blocks', { get: () => assert.fail('getter ran'), enumerable: true });
  const result = translateWithTasteOrFallback(source, candidate, 'mail', (doc, surface) => ({ doc, surface }));
  assert.equal(result.usedFallback, true);
  assert.equal(/** @type {Data} */ (result.ir).doc, source);
  assert.deepEqual(codes(result), ['unreadable-input@candidate']);
});
