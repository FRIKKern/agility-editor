import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditFieldSchemaConstraints, FIELD_CONSTRAINTS, validateFieldConstraints } from './field-constraints.js';

const field = (name, type, details = {}) => ({ name, type, title: name, ...details });
const schema = (...fields) => ({ type: 'article', fields });
const validate = (type, constraints, value) =>
  validateFieldConstraints(schema(field('sample', type, { constraints })), { sample: value }, 'web');
const codes = ({ findings }) => findings.map(({ code }) => code);
const audit = (...fields) => auditFieldSchemaConstraints(schema(...fields));
const hasCodes = (verdict, ...rules) => assert.deepEqual(codes(verdict), rules.map((rule) => 'field-' + rule));
const expect = (type, constraints, value, ...rules) =>
  hasCodes(validate(type, constraints, value), ...rules);
const failIfRead = () => assert.fail('An accessor was invoked.');
const accessor = (key) => Object.defineProperty({}, key, { enumerable: true, get: failIfRead });
const dictionary = (entries) => Object.assign(Object.create(null), entries);

test('freezes the catalog and detached verdicts', () => {
  assert.ok(Object.isFrozen(FIELD_CONSTRAINTS));
  assert.ok(Object.values(FIELD_CONSTRAINTS).every(Object.isFrozen));
  assert.deepEqual(FIELD_CONSTRAINTS.min, ['number', 'iso-date', 'iso-currency-amount']);
  const choices = ['draft'];
  const invalid = schema(field('status', 'string', { constraints: { enum: choices } }));
  const schemaVerdict = auditFieldSchemaConstraints(invalid);
  const result = validateFieldConstraints(invalid, { status: 'published' });
  for (const verdict of [schemaVerdict, result]) {
    assert.ok(Object.isFrozen(verdict));
    assert.ok(Object.isFrozen(verdict.findings));
    assert.ok(verdict.findings.every(Object.isFrozen));
  }
  choices.push('published');
  assert.ok(validateFieldConstraints(invalid, { status: 'published' }).ok);
  hasCodes(result, 'enum', 'enum', 'enum');
});

test('accepts boolean and per-surface requiredness with the mail alias', () => {
  const definition = schema(
    field('doc.summary', 'text', { required: { tui: true, web: false, mail: true } }),
    field('count', 'number', { required: true }), field('enabled', 'boolean', { required: true }),
  );
  const values = { doc: { summary: ' \n' }, count: 0, enabled: false };
  const all = validateFieldConstraints(definition, values);
  assert.deepEqual(all.findings.map(({ code, path, surface }) => [code, path, surface]), [
    ['field-required', 'values.doc.summary', 'email'], ['field-required', 'values.doc.summary', 'tui'],
  ]);
  assert.deepEqual(validateFieldConstraints(definition, values, 'mail'),
    validateFieldConstraints(definition, values, 'email'));
  assert.ok(validateFieldConstraints(definition, values, 'web').ok);
  hasCodes(validateFieldConstraints(definition, values, 'print'), 'surface');
  const legacy = validateFieldConstraints(schema(field('sample', 'string', { required: true })), {});
  assert.deepEqual(legacy.findings.map(({ surface }) => surface), ['web', 'email', 'tui']);
});

test('audits requiredness and schema independently from values', () => {
  const definition = schema(
    field('headline', 'text', { required: { mail: true, email: true } }),
    field('summary', 'string', { required: { mail: true, email: false } }),
    field('cta', 'url', { required: { print: true } }),
    field('cta', 'url'), field('doc.constructor', 'text'),
  );
  const audit = auditFieldSchemaConstraints(definition);
  assert.ok(!audit.ok);
  assert.deepEqual(audit.findings.map(({ code, path }) => [code, path]), [
    ['field-required', 'schema.fields[1].required'], ['field-required', 'schema.fields[2].required'],
    ['field-duplicate', 'schema.fields[3].name'], ['field-schema', 'schema.fields[4]'],
  ]);
  assert.ok(audit.findings.every(Object.isFrozen));
});

test('counts extended graphemes within inclusive length bounds', () => {
  const sample = 'e\u0301👨‍👩‍👧‍👦🇳🇴𐐷';
  expect('text', { minLength: 4, maxLength: 4 }, sample);
  expect('string', { minLength: 5 }, sample, 'min-length');
  expect('string', { maxLength: 3 }, sample, 'max-length');
  expect('text', { maxLength: 0 }, '');
  expect('text', { minLength: 1 }, '', 'min-length');
  expect('text', { minLength: 1 }, undefined);
  expect('url', { maxLength: 3 }, '/four', 'max-length');
});

test('checks finite bounds and step with bounded roundoff tolerance', () => {
  const constraints = { min: -0.3, max: 0.3, step: 0.1 };
  for (const value of [-0.3, -0.1 - 0.2, 0, 0.1 + 0.2, 0.3]) expect('number', constraints, value);
  expect('number', constraints, 0.31, 'max', 'step');
  expect('number', constraints, -0.4, 'min');
  expect('number', { step: 0.1 }, 0.30000001, 'step');
  for (const value of [NaN, Infinity, -Infinity, '0.3']) expect('number', constraints, value, 'value');
  const { MAX_VALUE, MIN_VALUE } = Number;
  expect('number', { min: -MAX_VALUE, step: MAX_VALUE }, MAX_VALUE);
  expect('number', { step: MIN_VALUE }, MIN_VALUE);
  expect('number', { step: 3 * MIN_VALUE }, MIN_VALUE, 'step');
  expect('number', { step: 0.125 }, 10 ** 12 + 0.0001, 'step');
});

test('restricts URLs to safe schemes and tightens them with explicit allowlists', () => {
  const constraints = { allowProtocols: ['HTTPS:', 'mailto'] };
  expect('url', constraints, 'HTTPS://example.invalid/story');
  expect('url', constraints, 'mailto:team@example.invalid');
  for (const link of ['http://example.invalid', 'tel:+123', '/story', '#section']) {
    expect('url', constraints, link, 'allow-protocols');
    expect('url', {}, link);
  }
  for (const link of [
    'javascript:alert(1)', 'DATA:text/html,payload', '//example.invalid', 'https:example.invalid',
    'https://@example.invalid', 'https://example.invalid/%0a',
    'ht\ntps://example.invalid', '/\\example.invalid', 'https://example.invalid/\u200b',
  ]) expect('url', constraints, link, 'value');
});

test('uses calendar dates and compares inclusive chronological bounds', () => {
  const limits = { format: 'iso-date', min: '2024-02-29', max: '2024-04-01' };
  for (const value of ['2024-02-29', '2024-03-01', '2024-04-01']) expect('string', limits, value);
  expect('string', limits, '2024-02-28', 'min');
  expect('string', limits, '2024-04-02', 'max');
  for (const value of ['1900-02-29', '2024-02-30', '0000-01-01', '2024-2-29']) {
    expect('string', limits, value, 'format');
  }
});

test('compares currency in exact minor units without conversion', () => {
  const limits = { format: 'iso-currency-amount', min: 'USD -0.01', max: 'USD 9007199254740993.00' };
  for (const value of ['usd -0.01', 'USD 0', 'USD 9007199254740993']) expect('string', limits, value);
  expect('string', limits, 'USD -0.02', 'min');
  expect('string', limits, 'USD 9007199254740993.01', 'max');
  for (const value of ['EUR 1', 'USD 0.011', 'USD 0\n']) {
    expect('string', limits, value, 'format');
  }
  const format = { format: 'iso-currency-amount' };
  expect('string', format, 'KWD 1.001');
  expect('string', format, 'JPY 1.5', 'format');
  expect('string', format, 'ZZZ 1', 'format');
});

test('checks literal enum membership and deterministic finding order', () => {
  expect('number', { enum: [0, 1] }, -0);
  expect('boolean', { enum: [false] }, false);
  expect('string', { enum: ['draft'] }, 'Draft', 'enum');
  const make = (constraints) => schema(field('sample', 'number', { constraints }));
  const values = { sample: 5 };
  const first = validateFieldConstraints(make({ enum: [2], step: 2, max: 2 }), values);
  assert.deepEqual(first, validateFieldConstraints(make({ max: 2, step: 2, enum: [2] }), values));
  assert.deepEqual(first.findings.map(({ code, surface }) => [code, surface]),
    ['field-max', 'field-step', 'field-enum'].flatMap((code) => ['web', 'email', 'tui'].map((id) => [code, id])));
});

test('rejects invalid and contradictory constraint definitions before checking values', () => {
  for (const [type, constraints] of [
    ['number', { min: 2, max: 1 }], ['number', { min: NaN }], ['number', { max: Infinity }],
    ['number', { step: -1 }], ['number', { step: 0 }], ['number', { step: Infinity }],
    ['string', { minLength: 2, maxLength: 1 }], ['text', { minLength: -1 }], ['text', { maxLength: 0.5 }],
    ['text', { minLength: 2 ** 54 }], ['number', { minLength: 1 }],
    ['text', { format: 'iso-date', min: '2024-02-29', max: '2024-02-28' }],
    ['text', { format: 'iso-date', min: '2023-02-29' }],
    ['string', { format: 'iso-currency-amount', min: 'USD 2', max: 'USD 1' }],
    ['string', { format: 'iso-currency-amount', min: 'USD 1', max: 'EUR 2' }],
    ['string', { format: 'iso-currency-amount', min: 'USD 1.001' }], ['url', { format: 'iso-date' }],
    ['url', { allowProtocols: ['javascript'] }], ['url', { allowProtocols: ['https', 'HTTPS:'] }],
    ['url', { allowProtocols: ['data'] }], ['url', { allowProtocols: [] }],
    ['text', { enum: [] }], ['text', { enum: ['a', 'a'] }], ['text', { enum: ['a', 1] }],
    ['url', { enum: ['data:text/html,payload'] }], ['text', { unknown: true }],
    ['text', null], ['text', { minLength: undefined }], ['text', { [Symbol('extra')]: true }],
  ]) {
    const definition = schema(field('sample', type, { constraints }));
    const audit = auditFieldSchemaConstraints(definition);
    hasCodes(audit, 'constraints');
    assert.deepEqual(audit, validateFieldConstraints(definition, {}));
  }
});

test('rejects accessor properties without invoking them', () => {
  const unreadableType = Object.defineProperty(field('sample', 'text'), 'type', { get: failIfRead });
  hasCodes(audit(unreadableType), 'schema');
  hasCodes(auditFieldSchemaConstraints(accessor('fields')), 'schema');
  hasCodes(audit(field('sample', 'text', {
    constraints: accessor('minLength'), required: accessor('mail'),
  })), 'required', 'constraints');
  const definition = schema(field('doc.sample', 'text', { required: true }));
  for (const values of [accessor('doc'), { doc: accessor('sample') }]) {
    hasCodes(validateFieldConstraints(definition, values, 'tui'), 'value');
  }
  expect('image', {}, accessor('src'), 'value');
  expect('portableDoc', {}, accessor('blocks'), 'value');
  expect('image', {}, { src: '/asset', toString: failIfRead, get units() { return failIfRead(); } });
});

test('accepts null-prototype records and refuses inherited field data', () => {
  const config = dictionary({ required: dictionary({ mail: true }), constraints: dictionary({ minLength: 1 }) });
  const entry = dictionary(field('doc.sample', 'text', config));
  const definition = dictionary(schema(entry));
  assert.ok(validateFieldConstraints(definition, dictionary({ doc: dictionary({ sample: 'yes' }) })).ok);
  const inherited = Object.create(accessor('sample'));
  hasCodes(validateFieldConstraints(definition, { doc: inherited }, 'mail'), 'value');
  hasCodes(validateFieldConstraints(definition, Object.create(accessor('doc'))), 'values');
  hasCodes(validateFieldConstraints(definition, Object.setPrototypeOf([], null)), 'values');
  hasCodes(auditFieldSchemaConstraints(Object.create(accessor('type'))), 'schema');
  expect('text', Object.create(accessor('maxLength')), '', 'constraints');
});

test('rejects sparse arrays, accessors, inherited entries and extra own slots', () => {
  const listAccessor = Object.defineProperty([], 0, { enumerable: true, get: failIfRead });
  const inherited = Object.setPrototypeOf(new Array(1), accessor('0'));
  const extra = Object.assign(new Array(1), { extra: 'draft' });
  for (const list of [new Array(1_000_000), listAccessor, inherited, extra, Object.assign(['draft'], { extra: 1 })]) {
    hasCodes(auditFieldSchemaConstraints({ type: 'article', fields: list }), 'schema');
    expect('text', { enum: list }, 'draft', 'constraints');
    expect('url', { allowProtocols: list }, '/story', 'constraints');
    expect('portableDoc', {}, { blocks: list }, 'value');
  }
});
