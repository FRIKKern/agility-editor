import assert from 'node:assert/strict';
import test from 'node:test';
import { IntentError, normalizeIntent, validateIntent } from './intent.js';

test('intent round trips as canonical detached data without filling in omitted hints', () => {
  const refs = Object.freeze(['story.title', 'asset.cover', 'story.action']);
  const input = Object.freeze({
    emphasis: 'strong', role: 'intro', boundFieldRefs: refs, fallbackKind: 'alt-text',
    keepTogether: false, readingGroup: 'Story', priority: 0,
  });
  const expected = {
    priority: 0, readingGroup: 'Story', keepTogether: false, fallbackKind: 'alt-text',
    boundFieldRefs: ['asset.cover', 'story.action', 'story.title'], role: 'intro', emphasis: 'strong',
  };
  const normalized = normalizeIntent(input, ['story.action']);
  assert.deepEqual(validateIntent(input), []);
  assert.deepEqual(normalized, expected);
  assert.deepEqual(Object.keys(normalized), Object.keys(expected));
  assert.equal(JSON.stringify(normalizeIntent(JSON.parse(JSON.stringify(normalized)))), JSON.stringify(expected));
  assert.notEqual(normalized.boundFieldRefs, refs);
  assert.deepEqual(refs, ['story.title', 'asset.cover', 'story.action']);
  assert.deepEqual(normalizeIntent(), {});
  assert.deepEqual(normalizeIntent({ boundFieldRefs: [] }), { boundFieldRefs: [] });
  assert.deepEqual(normalizeIntent({ priority: -0 }), { priority: 0 });
});

test('invalid intent shapes and hint values produce findings and no normalized value', () => {
  for (const [value, path] of [
    [null, 'intent'], [[], 'intent'], [Object.create({ priority: 1 }), 'intent'],
    [{ unknownHint: true }, 'intent.unknownHint'],
    [{ priority: '5' }, 'intent.priority'], [{ priority: -1 }, 'intent.priority'],
    [{ priority: 2.5 }, 'intent.priority'], [{ priority: Infinity }, 'intent.priority'],
    [{ priority: Number.MAX_SAFE_INTEGER + 1 }, 'intent.priority'],
    [{ readingGroup: '' }, 'intent.readingGroup'], [{ readingGroup: ' group ' }, 'intent.readingGroup'],
    [{ keepTogether: 0 }, 'intent.keepTogether'], [{ keepTogether: undefined }, 'intent.keepTogether'],
    [{ fallbackKind: '' }, 'intent.fallbackKind'], [{ fallbackKind: 'Link' }, 'intent.fallbackKind'],
    [{ role: 'two words' }, 'intent.role'], [{ emphasis: true }, 'intent.emphasis'],
  ]) {
    assert.equal(validateIntent(value)[0]?.path, path);
    assert.throws(() => normalizeIntent(value), IntentError);
  }
});

test('intent validates owned data without evaluating accessors or dropping hidden properties', () => {
  const intent = { get priority() { return assert.fail('read accessor'); }, [Symbol('hint')]: 'hidden' };
  Object.defineProperty(intent, 'role', { value: 'intro' });
  assert.deepEqual(validateIntent(intent).map(({ code }) => code), ['intent-key', 'intent-data', 'intent-data']);
  const refs = [];
  Object.defineProperty(refs, '0', { enumerable: true, get() { assert.fail('read reference accessor'); } });
  assert.equal(validateIntent({ boundFieldRefs: refs })[0].code, 'intent-ref');
});

test('field references reject sparse lists, duplicates and unsafe or missing paths', () => {
  for (const [refs, code] of [
    ['x', 'intent-refs'], [Array(2), 'intent-refs'], [Object.assign(['x'], { extra: 'y' }), 'intent-refs'],
    [['data.__proto__'], 'intent-ref'], [['data[0]'], 'intent-ref'], [['data..name'], 'intent-ref'],
    [[null], 'intent-ref'], [['same', 'same'], 'intent-ref-duplicate'],
  ]) {
    assert.equal(validateIntent({ boundFieldRefs: refs })[0].code, code);
    assert.throws(() => normalizeIntent({ boundFieldRefs: refs }), IntentError);
  }
  assert.throws(() => normalizeIntent({ boundFieldRefs: ['story.title'] }, ['z', 'a', 'z']), (error) => {
    assert.ok(error instanceof IntentError);
    assert.deepEqual(error.findings.map(({ message }) => message), [
      'missing required field reference a', 'missing required field reference z',
    ]);
    return true;
  });
});
