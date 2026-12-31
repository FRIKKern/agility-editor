import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { measurementFailure } from './proof-canvas.mjs';

test('navigation and measurement deadlines can be told apart from other failures', () => {
  for (const message of [
    'Editor did not load.',
    '/tmp/compact.html did not load in 30 s',
    'Page.navigate had no answer in 30 s',
    'Runtime.evaluate had no answer in 0.5 s',
    'net::ERR_TIMED_OUT',
    '/tmp/compact.html did not open: net::ERR_CONNECTION_TIMED_OUT',
  ]) equal(measurementFailure(new Error(message)), 'timeout', message);
  equal(measurementFailure(new DOMException('The operation timed out', 'TimeoutError')), 'timeout');
  equal(measurementFailure(new Error('/tmp/wide.html did not open: net::ERR_FILE_NOT_FOUND')), 'unknown');
  equal(measurementFailure(new Error('the page threw: Runtime.evaluate had no answer in 30 s')), 'unknown');
});
