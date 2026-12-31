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

test('coalesces empty values while preserving zero and false', () => {
  const result = evaluateDerivedFields({
    empty: { op: 'coalesce', args: ['', null] },
    zero: { op: 'coalesce', args: [ref('empty'), '', 0, 42] },
    flag: { op: 'coalesce', args: ['', false, true] },
    fallback: { op: 'coalesce', args: [ref('optional'), ref('zero')] },
    joined: '|{{empty}}|{{zero}}|{{flag}}|',
  }, { optional: null });
  assert.equal(result.ok, true);
  assert.deepEqual(result.values, { empty: null, zero: 0, fallback: 0, flag: false, joined: '||0|false|' });
});

test('counts list entries and Unicode code points, lowercases text and rounds finite numbers', () => {
  const result = evaluateDerivedFields({
    entries: { op: 'count', args: [ref('items')] },
    glyphs: { op: 'count', args: ['A😀🇳🇴'] },
    small: { op: 'round', args: [-0.1] },
    rounded: { op: 'round', args: [-2.5] },
    largest: { op: 'round', args: [Number.MAX_VALUE] },
    lower: { op: 'lower', args: ['ÉDITOR'] },
  }, { items: [{ name: 'a' }, { name: 'b' }] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.values, {
    entries: 2, glyphs: 4, largest: Number.MAX_VALUE, lower: 'éditor', rounded: -2, small: 0,
  });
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

test('walks a dependency chain longer than the JavaScript call stack', () => {
  const total = 15_000;
  const field = (index) => `f${String(index).padStart(5, '0')}`;
  const formulas = Object.fromEntries(Array.from({ length: total }, (_, i) => [
    field(i), i + 1 === total ? 'end' : `{{${field(i + 1)}}}`,
  ]));
  const result = evaluateDerivedFields(formulas);
  assert.equal(result.ok, true);
  assert.equal(result.order.length, total);
  assert.equal(result.order[0], field(total - 1));
  assert.equal(result.values[field(0)], 'end');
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

test('publishes one ordered plan, deduplicating Email aliases and keeping input rows untouched', () => {
  const formulas = Object.freeze({ title: '{{name}}', subtitle: '{{title}}!' });
  const doc = Object.freeze({ name: 'New', title: 'Old' });
  const rows = Object.freeze([
    binding('tui', 'terminal', 'title'), binding('mail', 'email', 'subtitle'),
    binding('email', 'email', 'subtitle'), binding('web', 'secondary', 'subtitle'),
    binding('web', 'hero', 'title'), binding('web', 'hero', 'name'),
  ].map((row) => Object.freeze(row)));
  const result = evaluateDerivedFields(formulas, doc, rows);
  assert.equal(result.ok, true);
  assert.deepEqual(result.plan, [
    { ...binding('web', 'hero', 'title'), value: 'New' },
    { ...binding('web', 'secondary', 'subtitle'), value: 'New!' },
    { ...binding('email', 'email', 'subtitle'), value: 'New!' },
    { ...binding('tui', 'terminal', 'title'), value: 'New' },
  ]);
  assert.deepEqual(result, evaluateDerivedFields(formulas, doc, [...rows].reverse()));
  assert.equal(rows[1].surface, 'mail');
  assert.equal(doc.title, 'Old');
});

test('explains an evaluated value and filters its destinations by either Email token', () => {
  const rows = [binding('web', 'hero', 'title'), binding('mail', 'hero', 'title')];
  const result = evaluateDerivedFields({ title: '{{name}} {{name}}' }, { name: 'New' }, rows);
  assert.deepEqual(explainDerivedValue(result, 'title', 'mail'), {
    field: 'title', op: 'template', refs: ['name'], value: 'New New',
    plan: [{ ...binding('email', 'hero', 'title'), value: 'New New' }], findings: [],
  });
  assert.deepEqual(explainDerivedValue(result, 'title', 'email'), explainDerivedValue(result, 'title', 'mail'));
  assert.equal(explainDerivedValue(result, 'title').plan.length, 2);
  assert.equal(explainDerivedValue(result, 'toString'), undefined);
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

test('reads data slots without invoking getters, inherited fields or object coercion', () => {
  const unexpected = () => { throw new Error('User code ran'); };
  const doc = {
    profile: Object.create({ name: 'inherited' }),
    get hidden() { return unexpected(); },
    object: { toString: unexpected },
  };
  assert.equal(evaluateDerivedFields({ label: '{{profile.name}}' }, doc).findings[0].code, 'derived-missing');
  assert.equal(evaluateDerivedFields({ label: '{{hidden}}' }, doc).findings[0].code, 'derived-missing');
  assert.equal(evaluateDerivedFields({ label: '{{object}}' }, doc).findings[0].code, 'derived-value');
  const args = [null];
  Object.defineProperty(args, 0, { get: unexpected });
  assert.equal(evaluateDerivedFields({ label: { op: 'upper', args } }).findings[0].code, 'derived-operand');
  const sparse = Array(2 ** 32 - 1);
  assert.equal(evaluateDerivedFields({ label: { op: 'concat', args: sparse } }).findings[0].code, 'derived-operand');
  const material = { get label() { return unexpected(); } };
  assert.equal(evaluateDerivedFields(material).findings[0].code, 'derived-formula');
});

test('rejects invalid operations, arities, bindings and non-finite numbers atomically', () => {
  const row = binding('tui', 't', 'good');
  for (const [formula, doc, code] of [
    [{ op: 'constructor', args: ['x'] }, {}, 'derived-formula'],
    [{ op: 'round', args: [] }, {}, 'derived-formula'],
    [{ op: 'round', args: ['3'] }, {}, 'derived-value'],
    [{ op: 'concat', args: [Infinity] }, {}, 'derived-operand'],
    [{ op: 'round', args: [ref('source')] }, { source: NaN }, 'derived-value'],
    ['{{source}}', { source: -Infinity }, 'derived-value'],
  ]) {
    // @ts-expect-error Invalid formulas are also accepted as untyped runtime inputs.
    const result = evaluateDerivedFields({ good: 'ready', z: formula }, doc, [row]);
    assert.equal(result.ok, false);
    assert.equal(result.findings[0].code, code);
    assert.deepEqual(result.values, {});
    assert.deepEqual(result.plan, []);
  }
  const result = evaluateDerivedFields({ good: 'ready' }, {}, [row, binding('print', 'p', 'good')]);
  assert.equal(result.ok, false);
  assert.equal(result.findings[0].code, 'derived-binding');
  assert.deepEqual(result.plan, []);
});

test('bounds derived text before joining expansions and after case conversion', () => {
  const text = 'ß'.repeat(500_001);
  /** @type {Definitions} */
  const formulas = {
    joined: { op: 'concat', args: [ref('source'), ref('source')] },
    upper: { op: 'upper', args: [ref('source')] },
  };
  for (const [field, formula] of Object.entries(formulas)) {
    const result = evaluateDerivedFields({ [field]: formula }, { source: text });
    assert.equal(result.ok, false);
    assert.equal(result.findings[0].code, 'derived-length');
    assert.deepEqual(result.values, {});
  }
});
