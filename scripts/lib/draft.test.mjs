import { deepEqual, equal, fail } from 'node:assert/strict';
import test from 'node:test';
import { MAX_DRAFT_BYTES } from '../../src/model/draft-size.js';
import { readDraftJson } from './draft.mjs';

const failure = { status: 413, error: 'The page is too big to save: over 1 MB.' };

test('drains a bounded oversized body with either declared or streamed length', async () => {
  const chunks = [Buffer.alloc(MAX_DRAFT_BYTES), Buffer.from('é')];
  for (const length of [undefined, MAX_DRAFT_BYTES + 2]) {
    let drained = false;
    const request = {
      headers: { 'content-length': length },
      async *iterator() {
        yield* chunks;
        drained = true;
      },
    };
    deepEqual(await readDraftJson(/** @type {any} */ (request)), failure);
    equal(drained, true);
  }
});

test('stops reading beyond the drain budget even when the length is unknown', async () => {
  const part = Buffer.alloc(MAX_DRAFT_BYTES);
  const request = {
    headers: {},
    async *iterator() {
      yield part;
      yield part;
      yield Buffer.from('x');
      fail('the reader requested more body data beyond the drain budget');
    },
  };
  deepEqual(await readDraftJson(/** @type {any} */ (request)), failure);
});
