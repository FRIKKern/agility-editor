import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateTasteTranslation } from './taste-translate.js';
import { DEPTH } from './taste-translate-read.js';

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

test('a value at the depth limit reads; one level more is a read-limit violation', () => {
  // The source is depth 0, its blocks 1, the block 2 and its note 3.
  const { source, candidate } = pair();
  source.blocks[0].note = chain(DEPTH - 3);
  assert.deepEqual(evaluateTasteTranslation(source, candidate, 'mail'), OK);
  source.blocks[0].note = chain(DEPTH - 2);
  assert.deepEqual(codes(evaluateTasteTranslation(source, candidate, 'mail')), ['read-limit@source']);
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
