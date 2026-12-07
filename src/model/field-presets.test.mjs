import assert from 'node:assert/strict';
import test from 'node:test';
import { FIELD_PRESETS, normalizeFieldValue, validateFieldValue } from './field-presets.js';

test('presets offer immutable formatting hints for existing storage types', () => {
  assert.deepEqual(Object.entries(FIELD_PRESETS).map(([name, { type, format }]) => [name, type, format]), [
    ['date', 'string', 'iso-date'],
    ['money', 'string', 'iso-currency-amount'],
    ['email', 'string', 'email'],
    ['url', 'url', 'absolute-http-url'],
    ['status', 'string', 'enum'],
    ['slug', 'string', 'slug'],
    ['percentage', 'number', 'percentage-points'],
  ]);
  assert.ok(Object.isFrozen(FIELD_PRESETS));
  for (const preset of Object.values(FIELD_PRESETS)) {
    assert.ok(Object.isFrozen(preset));
    assert.ok(preset.title && preset.hint);
  }
  assert.deepEqual(FIELD_PRESETS.status.options, ['draft', 'in-review', 'published', 'archived']);
  assert.ok(Object.isFrozen(FIELD_PRESETS.status.options));
});

test('normalization is deterministic and yields values the strict validator accepts', () => {
  const fixtures = [
    ['date', ' 2000-02-29 ', '2000-02-29'],
    ['date', '0001-01-01', '0001-01-01'],
    ['money', ' usd  12.5 ', 'USD 12.50'],
    ['money', 'USD 9007199254740993.01', 'USD 9007199254740993.01'],
    ['money', 'JPY -2', 'JPY -2'],
    ['money', 'kwd 2.5', 'KWD 2.500'],
    ['money', 'CLF 2', 'CLF 2.0000'],
    ['money', 'USD -0.0', 'USD 0.00'],
    ['email', ' A.Tag+list@EXAMPLE.TEST ', 'A.Tag+list@example.test'],
    ['url', ' HTTPS://EXAMPLE.TEST:443/a/../b?q=1#top ', 'https://example.test/b?q=1#top'],
    ['url', ' HTTP://EXAMPLE.TEST ', 'http://example.test/'],
    ['status', ' IN-REVIEW ', 'in-review'],
    ['slug', ' A page 4 ', 'a-page-4'],
    ['percentage', ' 12.5 % ', 12.5],
    ['percentage', '100.000%', 100],
    ['percentage', -0, 0],
    ['percentage', 0.25, 0.25],
  ];
  for (const [name, input, value] of fixtures) {
    assert.deepEqual(normalizeFieldValue(name, input), { ok: true, value });
    assert.deepEqual(normalizeFieldValue(name, value), { ok: true, value });
    assert.deepEqual(validateFieldValue(name, value), []);
    if (!Object.is(input, value)) {
      assert.deepEqual(validateFieldValue(name, input).map(({ code }) => code), ['field-canonical']);
    }
  }
});

/** @type {[keyof typeof FIELD_PRESETS, string, unknown[]][]} */
const plants = [
  ['date', 'calendar rollover and locale guesses', [
    '1900-02-29', '2024-02-30', '2023-02-29', '2024-04-31', '2024-00-01', '2024-13-01', '2024-01-00',
    '0000-01-01', '2024-2-09', '02/09/2024', '2024-02-09T10:00:00Z', '2024-02-09\n', 20240209,
  ]],
  ['money', 'unknown currency, implicit rounding and permissive decimal parsing', [
    'ZZZ 2', 'XXX 2', 'USD 1.001', 'JPY 1.0', 'KWD 1.2345', 'CLF 1.23456', 'USD 07', 'USD 1.2e3',
    'USD 1,000', 'USD 1.', '$10', '10 USD', 10, { amount: 10, currency: 'USD' },
  ]],
  ['email', 'loose mailbox and domain syntax', [
    'a..b@example.test', '.a@example.test', 'a.@example.test', 'a@@example.test', '"a"@example.test',
    'a@-example.test', 'a@example-.test', 'a@example..test', 'a@example', 'a@127.0.0.1', 'a@examp_le.test',
    'a@example.test\r\n', 'a'.repeat(65) + '@example.test', 'a@' + 'b'.repeat(64) + '.test',
    'a'.repeat(64) + '@' + ('b'.repeat(63) + '.').repeat(3) + 'test',
  ]],
  ['url', 'unsafe schemes and repaired or disguised authorities', [
    'javascript:void(0)', 'data:text/plain,test', 'ftp://example.test', 'mailto:a@example.test',
    '//example.test', '/section', 'https:example.test', 'https:/example.test', 'https:////example.test',
    'https://user:secret@example.test', 'https://@example.test', 'https://a\\example.test',
    'https://exa\tmple.test', 'https://example.test\n', 'https://example.test/a b', 'https://example.test/%2g',
    'https://example.test:99999', 'https://',
  ]],
  ['status', 'fallthrough to arbitrary enum values', ['pending', 'in review', 'constructor', '__proto__', 0]],
  ['slug', 'lossy punctuation or Unicode replacement', ['two--words', '-word', 'word-', 'a_b', 'a/b', 'café', 'K']],
  ['percentage', 'partial, non-finite or out-of-range numbers', [
    true, NaN, Infinity, -Infinity, -1, 100.01, '-1%', '101%', '100.000000000000000001%', '0x10', '1e2',
    '12.5oops', '25%%', '12,5', '.5', '0.' + '0'.repeat(325) + '1',
  ]],
];

for (const [name, fault, inputs] of plants) {
  test('plant rejects ' + fault, () => {
    const path = 'fields.sample';
    const findings = [{ code: 'field-' + name, path, message: FIELD_PRESETS[name].hint }];
    for (const input of inputs) {
      assert.deepEqual(normalizeFieldValue(name, input, path), { ok: false, findings }, String(input));
      assert.deepEqual(validateFieldValue(name, input, path), findings, String(input));
    }
  });
}

test('empty values and unknown presets fail without implicit object coercion', () => {
  const object = { toString() { throw new Error('Value was coerced'); } };
  for (const name of Object.keys(FIELD_PRESETS)) {
    for (const input of ['', ' ', undefined, null, [], object]) {
      assert.deepEqual(normalizeFieldValue(name, input), {
        ok: false, findings: [{ code: 'field-' + name, path: 'value', message: FIELD_PRESETS[name].hint }],
      });
    }
  }
  for (const name of ['toString', '__proto__', 'unknown', object]) {
    const findings = [{ code: 'field-preset', path: 'value', message: 'Choose a supported field preset.' }];
    assert.deepEqual(normalizeFieldValue(name, 'draft'), { ok: false, findings });
    assert.deepEqual(validateFieldValue(name, 'draft'), findings);
  }
});
