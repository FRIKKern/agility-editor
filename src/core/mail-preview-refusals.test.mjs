// The mail preview's copy of its section and context refuses what the mail transform's own copy refuses, in the same
// order, at the same path and in the same words: a read stops at the first refusal, a record's keys are visited in
// sorted order and a list's indexes in order, and a proxy it cannot read is refused at the argument it sits in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MailTransformError } from '../ops/mail-transform.js';
import { planMailPreview } from './mail-preview.js';

/** @param {string} text */
const body = (text) => ({ id: 'body', type: 'body', text });
/** @param {unknown[]} blocks */
const section = (blocks) => ({ id: 'story', type: 'section', blocks });
/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'story', fields: [{ name: 'story.copy', title: 'Story copy', type: 'string' }] };

/** The finding of the MailTransformError `run` throws. @param {() => unknown} run */
function finding(run) {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof MailTransformError, `expected a MailTransformError, got ${error}`);
    return error.finding;
  }
  return assert.fail('expected a refusal');
}

test('an unreadable proxy deep in an argument is refused at the argument', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const hostile = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  for (const bad of [proxy, hostile]) {
    assert.equal(finding(() => planMailPreview(section([bad]))).path, 'section');
    assert.equal(finding(() => planMailPreview(section([body('Hi.')]), { doc: { story: bad }, schema })).path, 'doc');
  }
});

test('a Symbol key on a list is refused as a key that is not a string', () => {
  const blocks = Object.assign([body('Hi.')], { [Symbol('tag')]: 1 });
  const seen = finding(() => planMailPreview(section(blocks)));
  assert.deepEqual([seen.path, seen.message], ['section.blocks', 'expected string keys']);
});

test('a list whose length counts its keys is described index by index: a hole is hidden', () => {
  const holed = [body('Hi.')];
  holed.length = 2;
  Object.assign(holed, { stray: 1 });
  const seen = finding(() => planMailPreview(section(holed)));
  assert.deepEqual([seen.path, seen.message], ['section.blocks', 'expected enumerable data properties']);
  // An index key at or past `length` counts like every other key; the indexes below `length` are what is described.
  const shifted = new Proxy([body('Hi.')], { ownKeys: () => ['5', 'length'] });
  assert.deepEqual(planMailPreview(section(shifted)), planMailPreview(section([body('Hi.')])));
});

test('a refusal made before a key is described stands when a later trap would throw', () => {
  const throws = () => { throw new Error('trap'); };
  const symbolic = new Proxy(body('Hi.'), { ownKeys: () => [Symbol('tag'), 'id', 'type', 'text'],
    getOwnPropertyDescriptor: throws });
  const odd = new Proxy(Object.assign(Object.create({ kind: 'odd' }), body('Hi.')),
    { getOwnPropertyDescriptor: throws });
  const cases = [[symbolic, 'expected string keys'], [odd, 'expected acyclic JSON data']];
  for (const [bad, message] of /** @type {[object, string][]} */ (cases)) {
    const seen = finding(() => planMailPreview(section([bad])));
    assert.deepEqual([seen.path, seen.message], ['section.blocks.0', message]);
  }
});

test('a record\'s keys are visited in sorted order, each value copied before the next key is described', () => {
  // `z` is the first own key and `a` the last, so only a sorted visit reaches `a` before `z`.
  const block = Object.defineProperty({}, 'z', { value: 1, enumerable: false });
  Object.assign(block, body('Hi.'), { a: [, 1] });
  const seen = finding(() => planMailPreview(section([block])));
  assert.deepEqual([seen.path, seen.message], ['section.blocks.0.a', 'expected a dense list']);
});

test('a key is described only once the keys before it are copied, so a refusal stops before the next key', () => {
  /** @type {string[]} */ const described = [];
  const target = Object.assign({ z: 1 }, body('Hi.'), { a: [, 1] });
  const block = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      described.push(String(key));
      if (key === 'z') throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const seen = finding(() => planMailPreview(section([block])));
  assert.deepEqual([seen.path, seen.message], ['section.blocks.0.a', 'expected a dense list']);
  assert.deepEqual(described, ['a']);
});

test('a value that is not JSON is refused at its own key, before a later key is described', () => {
  for (const value of [undefined, NaN, Infinity, () => 1, Symbol('s'), 1n]) {
    const block = Object.defineProperty({}, 'z', { value: 1, enumerable: false });
    Object.assign(block, body('Hi.'), { a: value });
    const seen = finding(() => planMailPreview(section([block])));
    assert.deepEqual([seen.path, seen.message], ['section.blocks.0.a', 'expected acyclic JSON data'], String(value));
  }
});
