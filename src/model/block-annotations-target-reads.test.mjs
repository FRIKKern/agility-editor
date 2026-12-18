// A target with only a block ID reads no slot or field path from Object.prototype, and a list whose length hides an
// item is refused, so neither can orphan a proposal, throw a getter's error or let a blocking proposal through.
import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewBlockAnnotations } from './block-annotations.js';

const draft = () => ({ id: 'review-1', kind: 'proposal', text: 'Check the block.',
  anchor: { docId: 'story', rev: 'rev-z', surface: 'email', target: { blockId: 'intro' } },
  author: { id: 'agent-1', name: 'Draft agent', kind: 'agent' } });
const snapshot = () => ({ docId: 'story', rev: 'rev-z', surface: /** @type {const} */ ('email'),
  blocks: [{ id: 'intro', type: 'paragraph', slots: { body: '' } }], schema: { fields: [] } });

/** What `run` returned or threw, so assertions run after clean-up. @param {() => unknown} run */
const outcome = (run) => {
  try {
    return { value: run() };
  } catch (error) {
    return { error };
  }
};

/** Runs `run` with `key` planted on Object.prototype and puts it back in finally.
 * @param {string} key @param {PropertyDescriptor} entry @param {() => unknown} run */
function planted(key, entry, run) {
  Object.defineProperty(Object.prototype, key, /** @type {PropertyDescriptor} */ ({ __proto__: null,
    configurable: true, enumerable: false, ...entry }));
  try {
    return outcome(run);
  } finally {
    delete Object.prototype[/** @type {keyof object} */ (key)];
  }
}

const locationOf = (/** @type {unknown} */ value) =>
  /** @type {ReturnType<typeof reviewBlockAnnotations>} */ (value).blockers[0].location;

test('Object.prototype gives a target with only a block ID no slot or field path', () => {
  const trap = () => { throw new Error('trap'); };
  for (const key of ['slot', 'fieldPath']) {
    for (const entry of /** @type {PropertyDescriptor[]} */ ([{ value: 'ghost', writable: true }, { get: trap }])) {
      const got = planted(key, entry, () => reviewBlockAnnotations([draft()], snapshot()));
      assert.equal(got.error, undefined, `${key}: nothing is thrown`);
      assert.deepEqual(locationOf(got.value), { state: 'current' }, `${key}: the target is still current`);
    }
  }
});

test('a list whose length hides an item is refused, not read as empty', () => {
  const lying = new Proxy([draft()], {
    getOwnPropertyDescriptor(target, key) {
      if (key !== 'length') return Reflect.getOwnPropertyDescriptor(target, key);
      return { value: 0, writable: true, enumerable: false, configurable: false };
    },
  });
  const got = outcome(() => reviewBlockAnnotations(lying, snapshot()));
  assert.ok(got.error instanceof TypeError, `refused, not ${JSON.stringify(got.value)}`);
  assert.equal(got.error.message, 'Review annotations need a list');
});
