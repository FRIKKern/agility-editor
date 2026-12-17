// Typing edits and options are read as own data: a missing key never reaches Object.prototype, a proxy's get trap
// never runs, and a trap that throws is a clean TypeError, never the trap's own error.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack, PERSON } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';

const EDIT = { sectionId: 's1', blockId: 'b1', field: 'title', before: 'Draft', after: 'Draft a' };
/** @type {import('./stack.js').Apply} */
const apply = (section, op) => ({ section: { ...section, title: op.after }, inverse: { ...op } });

/** Runs `read` with `values` planted on Object.prototype, then removes them, restoring Array.prototype.length too.
 * @template T @param {Record<string, unknown>} values @param {() => T} read @returns {T} */
function polluted(values, read) {
  const length = Array.prototype.length;
  try {
    for (const [key, value] of Object.entries(values)) {
      Object.defineProperty(Object.prototype, key, { value, writable: true, configurable: true });
    }
    return read();
  } finally {
    for (const key of Object.keys(values)) delete Object.prototype[/** @type {keyof object} */ (key)];
    Array.prototype.length = length;
  }
}

test('Object.prototype never supplies an option', () => {
  const stack = createStack({ apply });
  const typing = polluted({ maxChars: -1, windowMs: -1, splitOnNewline: 'yes' },
    () => createTypingBatcher({ apply, stack }));
  typing.update({ title: 'Draft' }, EDIT, 0);
  typing.update({ title: 'Draft a' }, { ...EDIT, before: 'Draft a', after: 'Draft ab' }, 10);
  assert.equal(typing.flush()?.label, 'Typed');
  assert.equal(stack.steps().length, 1);
  assert.equal(Object.hasOwn(Object.prototype, 'maxChars'), false);
});

test('Object.prototype never names the actor of an edit', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher({ apply, stack });
  polluted({ actor: 'mallory' }, () => typing.update({ title: 'Draft' }, EDIT, 0));
  assert.equal(typing.flush()?.actor, PERSON);
});

test('a proxy edit is read through its own data, and its get trap never runs', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher({ apply, stack });
  let gets = 0;
  const edit = new Proxy({ ...EDIT }, { get(target, key) { gets++; return key === 'after' ? 'EVIL' : target[key]; } });
  assert.equal(typing.update({ title: 'Draft' }, edit, 0).title, 'Draft a');
  assert.equal(gets, 0);
});

test('a trap that throws is refused as a TypeError, never passed on', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher({ apply, stack });
  const thrown = new Error('trap');
  const boom = () => { throw thrown; };
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const hostile = [new Proxy({ ...EDIT }, { getPrototypeOf: boom }), new Proxy({ ...EDIT }, { ownKeys: boom }),
    new Proxy({ ...EDIT }, { getOwnPropertyDescriptor: boom }), proxy];
  for (const edit of hostile) {
    assert.throws(() => typing.update({ title: 'Draft' }, /** @type {any} */ (edit), 0),
      (error) => error !== thrown && error instanceof TypeError && /plain data/.test(error.message));
    assert.throws(() => createTypingBatcher(/** @type {any} */ (edit)),
      (error) => error !== thrown && error instanceof TypeError && /plain data/.test(error.message));
  }
  assert.equal(stack.isOpen(), false);
  assert.equal(typing.flush(), null);
});
