// The binding audit reads its input once per call as own data: no getter runs, no prototype supplies a value, a
// proxy answers each question once, a callable is refused before any trap, and replaced built-ins decide nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditBindings as typed } from './binding-audit.js';

/** The API under hostile input: the argument is whatever a caller may pass. */
const auditBindings = /** @type {(input: unknown) => { ok: boolean, issues: Record<string, unknown>[] }} */ (
  /** @type {unknown} */ (typed));
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError
  && /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'binding-audit-unreadable';
const field = (name, type = 'text') => ({ name, type, title: name });

/** An input that reaches every issue kind on the web surface, with a Stage 2 overlay. */
function sample() {
  return {
    doc: { a: 'Visit', u: 'https://example.test/a', img: { src: '/a.png' }, rich: { blocks: [] }, story: { t: 'x' } },
    schema: { type: 'page', fields: [field('a'), field('u', 'url'), field('img', 'image'),
      field('rich', 'portableDoc'), field('z'), { ...field('b'), key: 'old' }, field('dup'), field('dup')] },
    surfaces: { web: { blocks: [
      { id: 'h', type: 'heading', binding: { field: 'a' }, intent: { role: 'lead' } },
      { id: 'c', type: 'heading', binding: { field: 'u' }, intent: { role: 'lead' } },
      { id: 'l', type: 'action', binding: { field: 'u', mode: 'link' } },
      { id: 'm', type: 'heading', binding: { field: 'story.t' } },
      { id: 'o', type: 'heading', binding: { field: 'old' } },
      { id: 'x', type: 'heading', binding: { field: 'nowhere' } },
      { id: 'n', type: 'field-bound' },
      { id: 'p', type: 'figure', binding: { field: 'img' } },
      { id: 'r', type: 'paragraph', binding: { field: 'rich' }, boundFieldRefs: ['a', { field: 'bad path!' }] },
      { id: 'd', type: 'heading', binding: { field: 'dup' } },
    ] } },
    overlays: { web: { blocks: [{ id: 'h', type: 'heading', binding: { field: 'a', fallback: 'x' } },
      { id: 'l', type: 'action', binding: { field: 'u', mode: 'link' }, hidden: true }] } },
  };
}
const expected = JSON.stringify(auditBindings(sample()));

test('a getter anywhere never runs and reads as an own undefined', () => {
  let runs = 0;
  const input = sample();
  const block = /** @type {Record<string, unknown>} */ (input.surfaces.web.blocks[0]);
  Object.defineProperty(block, 'text', { get() { runs++; return 'x'; }, enumerable: true });
  Object.defineProperty(input.doc, 'ghost', { get() { runs++; return 'x'; }, enumerable: true });
  Object.defineProperty(input.schema.fields[0], 'extra', { get() { runs++; return 'x'; } });
  assert.equal(JSON.stringify(auditBindings(input)), expected);
  const bound = sample();
  Object.defineProperty(bound.surfaces.web.blocks[0], 'binding', { get() { runs++; return { field: 'z' }; } });
  const issues = auditBindings(bound).issues.filter(({ blockId }) => blockId === 'h');
  assert.deepEqual(issues, []);
  assert.equal(runs, 0);
});

test('a function or a callable proxy anywhere is refused before any trap runs', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps++; return undefined; } });
  const callable = new Proxy(() => {}, handler);
  for (const bad of [() => {}, callable, class {}]) {
    const input = sample();
    /** @type {Record<string, unknown>} */ (input.doc).fn = bad;
    assert.throws(() => auditBindings(input), unreadable);
    assert.throws(() => auditBindings({ ...sample(), surfaces: { web: bad } }), unreadable);
  }
  assert.throws(() => auditBindings(callable), unreadable);
  assert.equal(traps, 0);
});

test('a throwing or revoked proxy is unreadable, and what a trap threw never reaches the caller', () => {
  const thrown = new Error('trap');
  const throwing = new Proxy({}, { ownKeys() { throw thrown; } });
  const describing = new Proxy({ a: 1 }, { getOwnPropertyDescriptor() { throw thrown; } });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const bad of [throwing, describing, revoked]) {
    const input = sample();
    /** @type {Record<string, unknown>} */ (input.surfaces.web.blocks[0]).intent = bad;
    assert.throws(() => auditBindings(input), (error) => error !== thrown && unreadable(error));
    assert.throws(() => auditBindings(bad), unreadable);
  }
});

test('planted Object.prototype and Array.prototype members supply nothing', () => {
  const planted = ['binding', 'type', 'blocks', 'child', 'block', 'sourceType', 'overlays', 'doc', 'fields',
    'schema', 'boundFieldRefs', 'boundFields', 'intent', 'role', 'hidden', 'mode', 'fallback', 'key', 'id', 'web'];
  const values = { binding: { field: 'z' }, blocks: [{ id: 'q', type: 'field-bound' }], hidden: true, web: {} };
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, { value: values[key] ?? 'planted', configurable: true });
    }
    Object.defineProperty(Array.prototype, '1', { get() { assert.fail('an index getter ran'); }, configurable: true });
    Object.defineProperty(Array.prototype, '9', { set() { assert.fail('an index setter ran'); }, configurable: true });
    const holes = sample();
    assert.equal(JSON.stringify(auditBindings(holes)), expected);
  } finally {
    for (const key of planted) delete (/** @type {Record<string, unknown>} */ (Object.prototype))[key];
    delete (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype)))['1'];
    delete (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype)))['9'];
  }
});
