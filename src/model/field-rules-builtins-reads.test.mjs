import assert from 'node:assert/strict';
import test from 'node:test';
import { validateFieldRules } from './field-rules.js';

const codes = (findings) => findings.map(({ code, path, surface }) => `${surface}:${code}@${path}`);

test('a replaced Number.isFinite leaves a valid number with min/max unaffected', () => {
  const schema = { type: 'post', fields: [{ name: 'n', type: 'number', title: 'N',
    constraints: { min: 0, max: 100 } }] };
  const saved = Number.isFinite;
  let result;
  try {
    Number.isFinite = () => false;
    result = validateFieldRules(schema, { n: 42 });
  } finally { Number.isFinite = saved; }
  assert.equal(Number.isFinite, saved);
  assert.deepEqual(result, []);
  assert.equal(Array.prototype.length, 0);
});

test('a replaced Number.isSafeInteger leaves a valid maxLength constraint intact', () => {
  const schema = { type: 'post', fields: [{ name: 't', type: 'string', title: 'T',
    constraints: { maxLength: 10 } }] };
  const saved = Number.isSafeInteger;
  let result;
  try {
    Number.isSafeInteger = () => false;
    result = validateFieldRules(schema, { t: 'ok' });
  } finally { Number.isSafeInteger = saved; }
  assert.equal(Number.isSafeInteger, saved);
  assert.deepEqual(result, []);
  assert.equal(Array.prototype.length, 0);
});

test('a replaced RegExp.prototype.exec gives exact kebab-case codes, accepts a safe link and refuses an unsafe one',
  () => {
    const schema = { type: 'post', fields: [
      { name: 'title', type: 'string', title: 'T', constraints: { maxLength: 3 } },
      { name: 'safe', type: 'url', title: 'S' },
      { name: 'bad', type: 'url', title: 'B' },
    ] };
    const saved = RegExp.prototype.exec;
    let result;
    try {
      RegExp.prototype.exec = /** @type {never} */ (() => null);
      result = validateFieldRules(schema,
        { title: 'hello', safe: '/path', bad: 'javascript:alert(1)' });
    } finally { RegExp.prototype.exec = saved; }
    assert.equal(RegExp.prototype.exec, saved);
    assert.deepEqual(codes(result).sort(), [
      'email:field-max-length@values.title',
      'email:field-url@values.bad',
      'tui:field-max-length@values.title',
      'tui:field-url@values.bad',
      'web:field-max-length@values.title',
      'web:field-url@values.bad',
    ]);
    assert.equal(Array.prototype.length, 0);
  });

test('a planted Object.prototype.localeMatcher does not make a text maxLength field throw', () => {
  const saved = Object.getOwnPropertyDescriptor(Object.prototype, 'localeMatcher');
  let result;
  try {
    Object.defineProperty(Object.prototype, 'localeMatcher',
      { configurable: true, value: 'x', writable: true, enumerable: true });
    const schema = { type: 'post', fields: [{ name: 't', type: 'string', title: 'T',
      constraints: { maxLength: 3 } }] };
    result = validateFieldRules(schema, { t: 'hello' });
  } finally {
    if (saved) Object.defineProperty(Object.prototype, 'localeMatcher', saved);
    else Reflect.deleteProperty(Object.prototype, 'localeMatcher');
  }
  assert.equal(Object.hasOwn(Object.prototype, 'localeMatcher'), false);
  assert.deepEqual(codes(result).sort(), [
    'email:field-max-length@values.t',
    'tui:field-max-length@values.t',
    'web:field-max-length@values.t',
  ]);
  assert.equal(Array.prototype.length, 0);
});
