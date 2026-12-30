// The client matrix reads a checkpoint once per call as own data, with built-ins taken at load: hostile proxies and
// lying lists are refused as data, and a huge input, memo hits included, stops on the call's own budget.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STEPS } from './mail-matrix-read.js';
import { evaluateMailMatrix } from './mail-matrix.js';

const keysOf = (result) => result.blockers.map(({ client, code, path }) => `${client} ${code} ${path}`);
const codes = (input) => keysOf(evaluateMailMatrix(input));
const refusedInput = ['all mail-matrix-input input'];

test('a huge input stops on the call budget, and a trap cannot end the call with its own throw', () => {
  const many = { features: Array.from({ length: STEPS }, () => 'custom-fonts') };
  const result = evaluateMailMatrix(many);
  assert.deepEqual(keysOf(result), refusedInput);
  assert.match(result.blockers[0].message, new RegExp(`over ${STEPS} reads`));
  assert.deepEqual(result.clients, []);
  for (const thrown of [result.blockers[0], new RangeError('stop'), { message: 'stop' }]) {
    const replay = new Proxy({}, { getPrototypeOf() { throw thrown; } });
    assert.deepEqual(codes(replay), refusedInput);
    const list = new Proxy([], { ownKeys() { throw thrown; } });
    assert.deepEqual(codes({ features: list }).slice(0, 1), ['all mail-feature-list features']);
  }
});
