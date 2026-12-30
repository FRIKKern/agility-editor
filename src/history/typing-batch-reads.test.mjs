// Typing edits and options are read as own data: a missing key never reaches Object.prototype, a proxy's get trap
// never runs, and a trap that throws is a clean TypeError, never the trap's own error.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';

const EDIT = { sectionId: 's1', blockId: 'b1', field: 'title', before: 'Draft', after: 'Draft a' };
/** @type {import('./stack.js').Apply} */
const apply = (section, op) => ({ section: { ...section, title: op.after }, inverse: { ...op } });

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
