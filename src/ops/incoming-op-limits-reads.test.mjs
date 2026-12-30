// incoming-op's one reader per call: a function is never read, every own key (string or symbol, enumerable or not)
// is described once, an accessor among an op's own keys is refused, a failed read is asked once, a list's keys are
// checked against its length before any item is described, and a call past its budget is refused as OpRefused with
// nothing leaking into the next call.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkIncomingOp, checkIncomingOps } from './incoming-op.js';
import { MAX_VISITS } from './incoming-op-read.js';
import { OpRefused } from './place.js';

/** @param {() => void} run */
function outcome(run) {
  try {
    run();
    return 'ok';
  } catch (error) {
    return error instanceof OpRefused ? `${error.code}: ${error.message}` : `raw ${error?.name}`;
  }
}
const NOT_A_VERB = 'op: an op names its verb as a string';

test('a call past its budget is refused as OpRefused, and the next call starts fresh', () => {
  const op = { op: 'place' }, many = new Array(MAX_VISITS).fill(op);
  assert.equal(outcome(() => checkIncomingOps(many)), 'op: a list of ops is too big to read');
  assert.equal(outcome(() => checkIncomingOps([op, op])), 'ok');
  assert.equal(outcome(() => checkIncomingOps(new Array(1000).fill(op))), 'ok');
});

test('plain ops answer as before', () => {
  assert.equal(outcome(() => checkIncomingOps([])), 'ok');
  assert.equal(outcome(() => checkIncomingOps({ op: 'place', block: { id: 'a', text: 'Hi' } })), 'ok');
  assert.equal(outcome(() => checkIncomingOps([{ op: 'place' }, 'place'])), NOT_A_VERB);
  assert.equal(outcome(() => checkIncomingOps([{ op: 'restore-site-styles' }])),
    'unsupported-op: Putting back site styles is only available through Undo.');
  assert.equal(outcome(() => checkIncomingOp({ op: 'set-site-styles', siteStyles: null })), 'ok');
  assert.equal(outcome(() => checkIncomingOp({ op: 'set-site-styles' })),
    'site-styles: set-site-styles takes siteStyles as data');
  try {
    checkIncomingOp({ op: 'set-site-styles', siteStyles: 'plain words' });
    assert.fail('refused');
  } catch (error) {
    assert.ok(error instanceof OpRefused);
    assert.deepEqual(error.findings,
      [{ code: 'invalid-site-styles', path: 'siteStyles.site', message: 'site styles are { skins }' }]);
  }
});
