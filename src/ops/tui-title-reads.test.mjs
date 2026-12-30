import assert from 'node:assert/strict';
import test from 'node:test';
import { blockTitle } from './tui-title.js';

/** Checks for a fresh TypeError of this module, never a trap's own, whose message matches `pattern`. */
const refused = (pattern = /./) => (/** @type {unknown} */ error) => error instanceof TypeError
  && /^tui-title: /.test(error.message) && pattern.test(error.message);

test('a throwing trap or a revoked proxy throws a fresh TypeError, never the trap\'s own', () => {
  const thrown = new Error('trap');
  const fail = () => {
    throw thrown;
  };
  const hostile = new Proxy({}, { get: fail, getOwnPropertyDescriptor: fail, ownKeys: fail, has: fail });
  const { proxy: revoked, revoke } = Proxy.revocable({ title: 'Gone' }, {});
  revoke();
  const blocks = [hostile, revoked, { type: 'video', child: hostile }, { type: 'cards', items: [hostile] },
    { type: 'cards', items: revoked }, { type: 'callout', text: hostile, content: 'Words' }];
  for (const block of blocks) {
    assert.throws(() => blockTitle(block, true), (error) => error !== thrown && refused()(error));
  }
});
