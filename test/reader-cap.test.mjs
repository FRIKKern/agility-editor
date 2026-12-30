// Replay font-file advances independently of the production estimates. Cover all printable pairs,
// Unicode floor witnesses and dense runs. The raw-file command also checks the complete Unicode set.
import { equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { labels, verify } from '../test-support/type-law.mjs';
import { replay } from '../test-support/type-metrics.mjs';
import { length } from '../test-support/type-proof.mjs';
import { units } from '../test-support/type-units.mjs';

test('TYPE-1 holds in all 50 face/style cases including 451,200 positioned printable pairs', () => {
  const files = replay(units, labels);
  equal(verify(files, []).length, 50);
  throws(() => verify([], []));
  throws(() => replay(units.subarray(1), labels));
});
