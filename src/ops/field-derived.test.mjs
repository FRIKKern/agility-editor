import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDerivedCycles, evaluateDerivedFields, explainDerivedValue } from './field-derived.js';

/** @typedef {Record<string, import('./field-derived.js').Formula>} Definitions */
const ref = (field) => ({ field });
const binding = (surface, blockId, field) => ({ surface, blockId, field });

test('interpolates nested fields and evaluates dependencies in a stable topological order', () => {
  /** @type {Definitions} */
  const formulas = {
    'copy.heading': '{{ loud }} / {{profile.role}} / {{enabled}}',
    loud: { op: 'upper', args: [ref('clean')] },
    clean: { op: 'trim', args: [ref('profile.name')] },
    label: { op: 'concat', args: ['(', ref('copy.heading'), ')'] },
  };
  const doc = { profile: { name: '  Ada  ', role: 'editor' }, enabled: false, loud: 'STALE' };
  const result = evaluateDerivedFields(formulas, doc);
  assert.equal(result.ok, true);
  assert.deepEqual(result.order, ['clean', 'loud', 'copy.heading', 'label']);
  assert.deepEqual(result.values, {
    clean: 'Ada', loud: 'ADA', 'copy.heading': 'ADA / editor / false', label: '(ADA / editor / false)',
  });
  assert.deepEqual(result, evaluateDerivedFields(Object.fromEntries(Object.entries(formulas).reverse()), doc));
  assert.equal(doc.loud, 'STALE');
});

test('finds overlapping cycles and self loops without including readers of a cycle', () => {
  const formulas = {
    consumer: '{{c}}', c: '{{a}}', b: '{{a}}', a: '{{b}}{{c}}', self: '{{self}}', valid: '{{source}}',
  };
  assert.deepEqual(detectDerivedCycles(formulas), [['a', 'b', 'c'], ['self']]);
  assert.deepEqual(detectDerivedCycles({ a: '{{base}}', b: '{{base}}', c: '{{a}}{{b}}' }), []);
  const result = evaluateDerivedFields(formulas, { a: 'stale', source: 'ok' }, [binding('web', 'w', 'valid')]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.cycles, [['a', 'b', 'c'], ['self']]);
  assert.deepEqual(result.values, {});
  assert.deepEqual(result.plan, []);
  assert.deepEqual(result.findings.map(({ code }) => code), ['derived-cycle', 'derived-cycle']);
  assert.equal(Object.hasOwn(explainDerivedValue(result, 'consumer'), 'value'), false);
});

test('reports missing inputs and withholds updates for every surface', () => {
  /** @type {Definitions} */
  const formulas = {
    heading: 'Title',
    missing: '{{profile.name}}/{{profile.name}}/{{absent}}',
    fallback: { op: 'coalesce', args: ['ready', ref('missing')] },
  };
  const bindings = ['web', 'email', 'tui'].map((surface) => binding(surface, 'hero', 'heading'));
  const result = evaluateDerivedFields(formulas, { profile: {} }, bindings);
  assert.equal(result.ok, false);
  assert.deepEqual(result.values, {});
  assert.deepEqual(result.order, []);
  assert.deepEqual(result.plan, []);
  assert.deepEqual(result.findings, [
    { code: 'derived-missing', path: 'definitions.missing', message: 'Missing field profile.name' },
    { code: 'derived-missing', path: 'definitions.missing', message: 'Missing field absent' },
  ]);
});

test('rejects malformed references and treats interpolated values as literal text', () => {
  for (const template of ['{{open', '{{}}', '{{profile..name}}', '{{constructor.name}}', '{{outer {{inner}}}}']) {
    assert.equal(evaluateDerivedFields({ label: template }).findings[0].code, 'derived-template');
  }
  const invalid = evaluateDerivedFields({ ['__proto__']: 'wrong' });
  assert.equal(invalid.findings[0].code, 'derived-field');
  const text = '{{absent}} ${process.exit()}';
  assert.deepEqual(evaluateDerivedFields({ label: '{{raw}}' }, { raw: text }).values, { label: text });
});
