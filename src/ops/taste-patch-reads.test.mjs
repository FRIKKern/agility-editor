import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from './place.js';
import { planTastePatch } from './taste-patch.js';

const page = () => ({
  blocks: [{ id: 'p1', type: 'paragraph', text: 'Hi' }, { id: 'f1', type: 'figure', src: '/a.png' }],
});
const rhythm = { blockId: 'p1', spacingRhythm: 'open' };

/** @param {unknown} checkpoint @param {unknown} candidate @param {unknown} [surface] */
const plan = (checkpoint, candidate, surface = 'web') => planTastePatch(/** @type {any} */ (checkpoint),
  /** @type {any} */ (surface), /** @type {any} */ (candidate));

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true, enumerable: false });
  try {
    run();
  } finally {
    delete proto[key];
  }
}

/** @param {() => unknown} fn @param {string} code @param {string} [path] */
function refuses(fn, code, path) {
  /** @type {any} */ let thrown = 'nothing';
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof OpRefused, `expected an OpRefused, got ${String(thrown)}`);
  assert.equal(thrown.code, code);
  if (path !== undefined) assert.equal(thrown.findings[0].path, path);
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const throwing = (target, value = undefined) => new Proxy(target, {
  get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
  getPrototypeOf() { throw value; }, has() { throw value; },
});
const hostile = () => [revoked(), throwing({}), throwing([]), throwing({}, new Error('trap'))];

test('a media hint needs the block\'s own media binding, not one on Object.prototype', () => {
  polluted(Object.prototype, 'binding', { mode: 'media' }, () => {
    const framed = [{ blockId: 'p1', mediaFraming: { fit: 'cover' } }];
    refuses(() => plan(page(), framed), 'target', 'refinements.0.mediaFraming');
  });
});

test('a checkpoint\'s blocks, ids, type and sections are its own data', () => {
  polluted(Object.prototype, 'blocks', page().blocks, () => {
    refuses(() => plan({ sections: [{ id: 's1' }] }, [rhythm]), 'checkpoint', 'checkpoint.sections.0.blocks');
  });
  polluted(Object.prototype, 'id', 'p1', () => {
    refuses(() => plan({ blocks: [{ type: 'paragraph' }] }, [rhythm]), 'checkpoint', 'checkpoint.blocks.0');
  });
  polluted(Object.prototype, 'type', 'section', () => {
    polluted(Object.prototype, 'id', 'forged', () => {
      const { diffSummary } = plan(page(), [rhythm]);
      assert.deepEqual(diffSummary.changes, [{ blockId: 'p1', kind: 'spacingRhythm', before: null, after: 'open' }]);
    });
  });
});

test('a refinement\'s block and section are its own data', () => {
  polluted(Object.prototype, 'sectionId', 'elsewhere', () => {
    assert.deepEqual(plan(page(), [rhythm]).apply().refinements, [rhythm]);
  });
  polluted(Object.prototype, 'blockId', 'p1', () => {
    refuses(() => plan(page(), [{ spacingRhythm: 'open' }]), 'target', 'refinements.0');
  });
});

test('a checkpoint or candidate a proxy makes unreadable is refused, never thrown through', () => {
  for (const value of hostile()) {
    refuses(() => plan(value, [rhythm]), 'checkpoint', 'checkpoint');
    refuses(() => plan(page(), value), 'refinement', 'refinements');
    refuses(() => plan({ blocks: [value] }, [rhythm]), 'checkpoint');
  }
});

test('a transparent proxy checkpoint is refused, not thrown through by the clone', () => {
  refuses(() => plan(new Proxy(page(), {}), [rhythm]), 'checkpoint', 'checkpoint');
});

test('apply and inverse refuse a hostile current value as stale, never thrown through', () => {
  const planned = plan(page(), [rhythm]);
  for (const value of hostile()) {
    refuses(() => planned.apply(value), 'stale', 'checkpoint');
    refuses(() => planned.inverse(/** @type {any} */ (value)), 'stale', 'preview');
    refuses(() => planned.apply({ blocks: [value, page().blocks[1]] }), 'stale', 'checkpoint');
  }
  const preview = planned.apply(page());
  assert.deepEqual(planned.inverse(preview), page());
});

test('the plan keeps the checkpoint it validated, even if reading the refinements changes it', () => {
  const checkpoint = page();
  const framed = [{ blockId: 'f1', mediaFraming: { fit: 'cover' } }];
  const candidate = new Proxy(framed, {
    ownKeys(target) {
      checkpoint.blocks[1].type = 'paragraph';
      return Reflect.ownKeys(target);
    },
  });
  const planned = plan(checkpoint, candidate);
  assert.equal(planned.apply(page()).checkpoint.blocks[1].type, 'figure');
});
