// buildSurfaceDiff reads each snapshot as its own data: a key the snapshot lacks is absent, even when
// Object.prototype holds it, and a snapshot or stage that throws when read is an invalid snapshot, never a throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceDiff as typed } from './surface-diff.js';

// These inputs break the types on purpose, so the call takes anything.
const buildSurfaceDiff = /** @type {(checkpoint: unknown, candidate: unknown) => ReturnType<typeof typed>} */ (typed);

/** @returns {any} */
const capture = () => ({
  bindings: [{ field: 'event.name' }],
  blocks: [
    { id: 'intro', prose: 'Workshop', bindings: [{ field: 'event.title', mode: 'text' }], visual: { layout: 'stack' } },
    { id: 'visit', prose: null },
  ],
});
const stage = () => ({ web: capture(), email: capture(), tui: capture() });
const decisions = (result) => [result.decision, ...result.comparisons.map(({ decision }) => decision)];
const codes = (result) => result.comparisons.flatMap(({ violations }) => violations.map(({ code }) => code));
const clean = ['review-stage-2', 'review-stage-2', 'review-stage-2', 'review-stage-2'];

/** Run `body` with `key` set on Object.prototype, and always take it off again. */
function polluted(key, value, body) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true, enumerable: false });
  try {
    body();
  } finally {
    delete Object.prototype[key];
  }
}

const trap = () => { throw new Error('trap'); };
const hostile = () => new Proxy({}, { get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap,
  getPrototypeOf: trap });
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

test('inherited snapshot, block and binding keys do not change a clean diff', () => {
  /** @type {[string, unknown][]} */
  const keys = [['readingOrder', ['ghost']], ['bindings', 'none'], ['visual', 7], ['mode', 'bogus'],
    ['fallback', 1]];
  for (const [key, value] of keys) {
    polluted(key, value, () => {
      const result = buildSurfaceDiff(stage(), stage());
      assert.deepEqual(decisions(result), clean, key);
      assert.deepEqual(codes(result), [], key);
    });
  }
});

test('an inherited block list or id never stands in for a missing one', () => {
  polluted('blocks', [{ id: 'ghost', prose: null }], () => {
    const result = buildSurfaceDiff({ ...stage(), web: {} }, stage());
    assert.equal(result.comparisons[0].decision, 'checkpoint-unavailable');
    assert.deepEqual(result.comparisons[0].violations.map(({ path }) => path), ['snapshot.blocks']);
  });
  polluted('id', 'ghost', () => {
    const web = { blocks: [{ prose: 'Workshop' }] };
    const result = buildSurfaceDiff({ ...stage(), web }, { ...stage(), web });
    assert.equal(result.comparisons[0].decision, 'checkpoint-unavailable');
    assert.deepEqual(result.comparisons[0].violations.map(({ path, side }) => [side, path]),
      [['checkpoint', 'snapshot.blocks[0]'], ['candidate', 'snapshot.blocks[0]']]);
  });
});

test('inherited visual evidence is no evidence: an own value against none is a delta', () => {
  polluted('spacing', 4, () => {
    const candidate = stage();
    candidate.web.visual = { spacing: 4 };
    const [web] = buildSurfaceDiff(stage(), candidate).comparisons;
    assert.deepEqual(web.visualDeltas, [{ kind: 'spacing', candidate: 4 }]);
  });
});

test('a snapshot that throws when read is an invalid snapshot, never a throw', () => {
  for (const [name, make] of /** @type {[string, () => object][]} */ ([['hostile', hostile], ['revoked', revoked]])) {
    const result = buildSurfaceDiff({ ...stage(), email: make() }, { ...stage(), tui: make() });
    assert.deepEqual(decisions(result), ['checkpoint-unavailable', 'review-stage-2', 'checkpoint-unavailable',
      'rollback-to-stage-1'], name);
    assert.deepEqual(codes(result), ['invalid-snapshot', 'invalid-snapshot'], name);
  }
});

test('a thrown undefined, a throwing getter and a hostile list length are invalid snapshots', () => {
  const thrower = new Proxy({}, { getPrototypeOf() { throw undefined; } });
  const getter = Object.defineProperty(capture(), 'blocks', { enumerable: true, get: trap });
  const length = new Proxy([], { get: (target, key) => key === 'length' ? { [Symbol.toPrimitive]: trap }
    : Reflect.get(target, key) });
  for (const web of [thrower, getter, { blocks: length }]) {
    const result = buildSurfaceDiff({ ...stage(), web }, stage());
    assert.equal(result.comparisons[0].decision, 'checkpoint-unavailable');
    assert.deepEqual(codes(result), ['invalid-snapshot']);
  }
});

test('a stage that throws when read leaves every surface unavailable, never a throw', () => {
  for (const make of [hostile, revoked, () => new Proxy({}, { getOwnPropertyDescriptor() { throw undefined; } })]) {
    const result = buildSurfaceDiff(make(), stage());
    assert.deepEqual(decisions(result), ['checkpoint-unavailable', 'checkpoint-unavailable',
      'checkpoint-unavailable', 'checkpoint-unavailable']);
    assert.deepEqual(codes(result), ['invalid-snapshot', 'invalid-snapshot', 'invalid-snapshot']);
    const back = buildSurfaceDiff(stage(), make());
    assert.deepEqual(decisions(back), ['rollback-to-stage-1', 'rollback-to-stage-1', 'rollback-to-stage-1',
      'rollback-to-stage-1']);
  }
});

test('a surface behind an accessor holds no snapshot, even when Object.prototype holds a value', () => {
  let reads = 0;
  const web = { enumerable: true, get: () => { reads += 1; return capture(); } };
  const checkpoint = Object.defineProperty(stage(), 'web', web);
  polluted('value', capture(), () => {
    const result = buildSurfaceDiff(checkpoint, stage());
    assert.equal(result.comparisons[0].decision, 'checkpoint-unavailable');
    assert.deepEqual(codes(result), ['invalid-snapshot']);
  });
  assert.equal(reads, 0);
});

test('a sparse list or one with extra keys is an invalid snapshot, even under Array.prototype pollution', () => {
  const holes = capture();
  holes.blocks = [holes.blocks[0], , holes.blocks[1]];
  const extra = Object.assign(capture().blocks, { note: 'x' });
  Array.prototype[1] = { id: 'ghost', prose: null };
  try {
    for (const web of [holes, { blocks: extra }]) {
      const result = buildSurfaceDiff({ ...stage(), web }, stage());
      assert.equal(result.comparisons[0].decision, 'checkpoint-unavailable');
      assert.deepEqual(codes(result), ['invalid-snapshot']);
    }
  } finally {
    delete Array.prototype[1];
  }
});
