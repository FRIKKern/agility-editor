import assert from 'node:assert/strict';
import test from 'node:test';
import { validateFieldRules } from './field-rules.js';

const surfaces = ['web', 'email', 'tui'];
const field = (name, type, options = {}) => ({ name, type, title: 'Sample', ...options });
const schema = (...fields) => ({ type: 'article', fields });
const triples = (...entries) => entries.flatMap(([code, path]) => surfaces.map((surface) => [code, path, surface]));
const locations = (findings) => findings.map(({ code, path, surface }) => [code, path, surface]);
const levels = (findings) => findings.map(({ severity }) => severity);
const unreadable = () => assert.fail('Getter ran');

function expectIssues(definition, values, ...entries) {
  const findings = validateFieldRules(definition, values);
  assert.deepEqual(locations(findings), triples(...entries));
  assert.ok(findings.every(({ severity }) => severity === 'blocking'));
}

function expectInvalid(type, key, value) {
  expectIssues(schema(field('sample', type, { [key]: value })), {}, [`field-${key}`, `schema.fields[0].${key}`]);
}

function expectRules(type, constraints, sample, ...codes) {
  expectIssues(schema(field('sample', type, { constraints })), { sample }, ...codes.map((c) => [c, 'values.sample']));
}

test('required fields accept zero and false but need stored values', () => {
  const definition = schema(
    field('sample.title', 'text', { required: true, default: 'Fallback', constraints: { minLength: 2 } }),
    field('count', 'number', { required: true }), field('enabled', 'boolean', { required: true }),
    field('body', 'portableDoc', { required: true }), field('image', 'image'), field('optional', 'string'),
  );
  const values = { count: 0, enabled: false, body: { blocks: [] }, image: '/asset', optional: null };
  for (const sample of [{}, { title: null }, { title: '' }, { title: '\u00a0\t' }]) {
    expectIssues(definition, { ...values, sample }, ['field-required', 'values.sample.title']);
  }
  expectIssues(definition, { ...values, sample: { title: 'Hi' } });
});

test('reads own data at exact nested paths', () => {
  const definition = schema(field('sample.title', 'string', { required: true }));
  const accessor = { get title() { return unreadable(); } };
  const inherited = Object.create({ title: 'Inherited' });
  for (const values of [{ 'sample.title': 'Flat' }, { sample: inherited }, { sample: accessor }, { sample: [] }]) {
    expectIssues(definition, values, ['field-required', 'values.sample.title']);
  }
  const sample = Object.assign(Object.create(null), { title: 'Own' });
  expectIssues(definition, { sample });
});

test('checks types before constraints', () => {
  expectRules('string', { minLength: 2 }, 0, 'field-value');
  expectRules('number', { min: 1 }, '0', 'field-value');
  expectRules('number', { max: 1 }, Infinity, 'field-value');
  expectRules('url', { minLength: 2 }, false, 'field-value');
  expectRules('portableDoc', {}, [], 'field-value');
});

for (const type of ['number', 'boolean', 'portableDoc', 'image', 'url']) {
  test(`blank required ${type} values still block`, () => {
    const options = { required: true, severity: { web: { required: 'warning' } } };
    const definition = schema(field('sample', type, options));
    const code = type === 'url' ? 'field-url' : 'field-value';
    for (const sample of [type === 'url' ? '\t\n' : '   ', '']) {
      expectIssues(definition, { sample }, [code, 'values.sample']);
    }
  });
}

test('orders findings and overrides severity by surface', () => {
  const definition = schema(
    field('first', 'string', {
      constraints: Object.freeze({ charset: 'abc', minLength: 3, prefix: 'a' }),
      severity: { web: { charset: 'warning' }, email: { minLength: 'warning', prefix: 'warning' } },
    }),
    field('next', 'text', { required: true, severity: { tui: { required: 'warning' } } }),
  );
  const values = Object.freeze({ first: 'x' });
  const findings = validateFieldRules(definition, values);
  assert.deepEqual(locations(findings), triples(
    ['field-min-length', 'values.first'], ['field-prefix', 'values.first'],
    ['field-charset', 'values.first'], ['field-required', 'values.next'],
  ));
  assert.deepEqual(levels(findings), [
    'blocking', 'warning', 'blocking', 'blocking', 'warning', 'blocking',
    'warning', 'blocking', 'blocking', 'blocking', 'blocking', 'warning',
  ]);
  assert.equal(findings[0].message, 'Use at least 3 graphemes.');
  assert.deepEqual(validateFieldRules(definition, values), findings);
});

test('counts graphemes at inclusive bounds', () => {
  const combined = 'e\u0301👍🏽👩‍👩‍👧‍👦🇳🇴\r\n';
  expectRules('text', { minLength: 5, maxLength: 5 }, combined);
  expectRules('text', { minLength: 6 }, combined, 'field-min-length');
  expectRules('text', { maxLength: 4 }, combined, 'field-max-length');
  expectRules('string', { maxLength: 0 }, 'a', 'field-max-length');
  expectRules('string', { minLength: 0, maxLength: 0 }, '');
  expectRules('string', { minLength: 1 }, '', 'field-min-length');
  expectRules('string', { minLength: 1 }, undefined);
});

test('matches literal prefixes and Unicode charsets', () => {
  const constraints = { prefix: '(a+)*', charset: '(a+)*é🦊 ' };
  expectRules('text', constraints, '(a+)* é🦊');
  expectRules('text', constraints, 'a'.repeat(100_000), 'field-prefix');
  expectRules('text', constraints, '(a+)* e\u0301', 'field-charset');
  expectRules('text', { prefix: ' ' }, ' x');
  expectRules('text', { prefix: 'Ab' }, 'ab', 'field-prefix');
  expectRules('text', { charset: 'a-z' }, 'm', 'field-charset');
});

test('matches scalar enum choices exactly', () => {
  for (const [type, choices, valid, invalid] of [
    ['text', ['outline', 'final'], 'final', 'Final'], ['number', [0, 2], -0, 1], ['boolean', [false], false, true],
  ]) {
    expectRules(type, { enum: choices }, valid);
    expectRules(type, { enum: choices }, invalid, 'field-enum');
  }
});

test('checks inclusive bounds and steps from min', () => {
  const constraints = { min: -0.3, max: 0.3, step: 0.2 };
  const check = (value, ...codes) => expectRules('number', constraints, value, ...codes);
  for (const value of [-0.3, -0.1, 0.1, 0.3]) check(value);
  check(-0.5, 'field-min');
  check(0.5, 'field-max');
  check(0, 'field-step');
  check(0.4, 'field-max', 'field-step');
  expectRules('number', { step: 0.1 }, 0.3);
  expectRules('number', { step: 0.1 }, 0.1 + 0.2, 'field-step');
});

test('checks steps across numeric magnitudes', () => {
  expectRules('number', { step: 3 }, 1e100, 'field-step');
  expectRules('number', { step: 1e-300 }, 1e300);
  expectRules('number', { step: 5e-324 }, Number.MIN_VALUE);
});

test('accepts supported link forms', () => {
  for (const value of [
    'HTTPS://site.invalid:443/a%20b?step=1#start', 'http://site.invalid/', '/story', '../story', './story',
    '#start', '?part=2', 'MaIlTo:a+tag@site.invalid', 'tel:+47-1234',
  ]) expectRules('url', {}, value);
});

test('rejects unsafe and ambiguous links', () => {
  for (const value of [
    'javascript:void(0)', 'data:text/plain,x', '//site.invalid', '/\\site.invalid',
    'https:site.invalid', 'https:////site.invalid', 'https://u:p@site.invalid', 'https://@site.invalid',
    'http://site.invalid:65536/', 'https://site.invalid/a b', 'https://site.invalid/%2g', '/a%00b',
    '/a%7fb', '/a\u0085b', '/\u202eb', '/\ud800', '\thttps://site.invalid', '/a\nb',
    'mailto:a@site.invalid?subject=Sample', 'mailto:a%0a@site.invalid', 'mailto:a@site.invalid#start',
    'mailto:missing-domain', 'tel:', 'tel:+12--34',
  ]) expectRules('url', {}, value, 'field-url');
});

test('explicit URL format requires absolute HTTP or HTTPS', () => {
  expectRules('text', { format: 'url' }, 'HTTPS://Site.invalid:443/path');
  expectRules('text', { format: 'url' }, 'https://site.invalid/%0A', 'field-format');
  expectRules('url', { format: 'url' }, '/story', 'field-format');
});

test('checks mailbox syntax without normalization', () => {
  const constraints = { format: 'email', prefix: 'A.' };
  expectRules('text', constraints, 'A.Tag+list@SITE.INVALID');
  for (const value of [
    'a..b@site.invalid', 'a@site', 'a@site-.invalid', 'a@site.123', 'a@127.0.0.1',
    'a@site.invalid\r\n', ' a@site.invalid', 'a@site.invalid\u200b', 'a'.repeat(65) + '@site.invalid',
    'a@' + 'b'.repeat(64) + '.invalid', 'a'.repeat(100_000) + '@site.invalid',
  ]) expectRules('string', { format: 'email' }, value, 'field-format');
});

test('requires alt text for strings and image objects', () => {
  const definition = schema(field('media', 'image', {
    constraints: { altRequired: true }, severity: { web: { altRequired: 'warning' } },
  }));
  for (const media of ['/asset', { src: '/asset', alt: ' \n\t' }]) {
    const findings = validateFieldRules(definition, { media });
    assert.deepEqual(locations(findings), triples(['field-alt-required', 'values.media.alt']));
    assert.deepEqual(levels(findings), ['warning', 'blocking', 'blocking']);
  }
  expectIssues(definition, { media: { src: '/asset', alt: 'Diagram' } });
  expectRules('image', { altRequired: false }, { src: '/asset', alt: '' });
  expectRules('image', { altRequired: true }, { src: '/asset', alt: 4 }, 'field-value');
});

test('checks aspect bounds and gives dimensions precedence', () => {
  const definition = schema(field('media', 'image', { constraints: { minAspectRatio: 1, maxAspectRatio: 2 } }));
  const check = (details, ...codes) => expectIssues(definition, { media: { src: '/asset', ...details } },
    ...codes.map((code) => [code, 'values.media.aspectRatio']));
  for (const details of [{ width: 80, height: 80 }, { width: 160, height: 80 }, { aspectRatio: 1.5 }]) {
    check(details);
  }
  check({ width: 80, height: 160, aspectRatio: 1.5 }, 'field-min-aspect-ratio');
  check({ width: 240, height: 80 }, 'field-max-aspect-ratio');
  for (const details of [{}, { aspectRatio: '1.5' }, { width: 80, aspectRatio: 1.5 }, { width: 80, height: 0 }]) {
    check(details, 'field-min-aspect-ratio', 'field-max-aspect-ratio');
  }
});

test('rejects malformed schema and duplicate or unsafe fields', () => {
  for (const definition of [null, {}, { type: 'article', fields: new Array(100_000) }]) {
    expectIssues(definition, {}, ['field-schema', 'schema']);
  }
  expectIssues(schema(), [], ['field-values', 'values']);
  const definition = schema(field('sample', 'text'), field('sample', 'text'), field('meta.__proto__', 'string'),
    field('sample.other', 'unsupported'), field('count', 'number', { required: 'yes' }));
  expectIssues(definition, {},
    ['field-duplicate', 'schema.fields[1].name'], ['field-schema', 'schema.fields[2]'],
    ['field-schema', 'schema.fields[3]'], ['field-schema', 'schema.fields[4]']);
});

test('checks constraints even when values are missing', () => {
  const accessor = { get maxLength() { return unreadable(); } };
  const cases = [
    ['text', null], ['text', accessor], ['text', { pattern: '(x+)*' }], ['text', { step: 1 }],
    ['text', { minLength: 4, maxLength: 2 }], ['text', { minLength: -1 }], ['text', { maxLength: 1.2 }],
    ['text', { prefix: '' }], ['text', { charset: '' }], ['text', { format: 'unknown' }], ['url', { format: 'email' }],
    ['number', { min: 4, max: 2 }], ['number', { step: 0 }], ['number', { step: Infinity }],
    ['image', { altRequired: 1 }], ['image', { minAspectRatio: 2, maxAspectRatio: 1 }],
    ['portableDoc', { enum: ['x'] }],
  ];
  for (const [type, constraints] of cases) expectInvalid(type, 'constraints', constraints);
});

test('rejects malformed or unsafe enum choices', () => {
  const accessor = ['draft'];
  Object.defineProperty(accessor, 0, { get: unreadable });
  for (const choices of [[], new Array(100_000), accessor, ['draft', 1], ['draft', 'draft'], { 0: 'draft' }]) {
    expectInvalid('text', 'constraints', { enum: choices });
  }
  expectInvalid('url', 'constraints', { enum: ['//site.invalid'] });
});

test('rejects invalid severity declarations', () => {
  const accessor = { get step() { return unreadable(); } };
  for (const severity of [null, { mail: { step: 'warning' } }, { web: { step: 'ignore' } },
    { email: { width: 'warning' } }, { tui: null }, { tui: accessor }]) {
    expectInvalid('number', 'severity', severity);
  }
});
