// A transaction, a batch and typing read a stack's methods once as its own data, read apply results and undo steps by
// their own data, and lean only on built-ins taken at load: a getter, a proxy trap, Object.prototype or a replaced
// Number, Array or error built-in changes nothing, and what a trap makes unreadable is a fresh HistoryError.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coalesceTyping, createBatch, runTransaction } from './batch.js';
import { createStack, HistoryError } from './stack.js';

/** Numbers as sections: an op adds itself, and its inverse takes it away. */
const apply = (/** @type {any} */ section, /** @type {any} */ op) => ({ section: section + op, inverse: -op });

/** A proxy whose every trap throws, a revoked one, and one whose get trap counts its runs. */
const throwing = () => new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

/** @param {unknown} error */
const refused = (error) => error instanceof HistoryError && !/trap/.test(String(error));

test('a stack getter never runs, and a hostile stack is a fresh HistoryError', () => {
  let ran = 0;
  const stack = createStack({ apply });
  const getter = { ...stack, get gesture() { ran++; return stack.gesture; },
    get commit() { ran++; return stack.commit; } };
  for (const bad of [getter, throwing(), revoked(), null, undefined, 1]) {
    assert.throws(() => runTransaction(/** @type {any} */ (bad), 0, 'x', [1]), refused);
    assert.throws(() => createBatch(/** @type {any} */ (bad), 0, 'x'), refused);
    assert.throws(() => coalesceTyping(/** @type {any} */ (bad), { apply }), refused);
  }
  assert.equal(ran, 0);
});
