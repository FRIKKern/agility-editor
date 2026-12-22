import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { starterNotes, starterWords } from './starter-words.js';

const HEADING = { id: 'h', type: 'heading', heading: 'Write a heading' };
const HEADING_NOTE = 'Heading “Write a heading” still says its starter words.';
const LIST_NOTE = 'List “Write the first point” still says its starter words.';

/** A copy of `base` with `count` more own keys. @param {object} base @param {number} count */
function wide(base, count) {
  /** @type {Record<string, unknown>} */ const out = { ...base };
  for (let i = 0; i < count; i++) out[`k${i}`] = i;
  return out;
}

test('a wide block or a long list repeated thousands of times is read and noted once per call', () => {
  const block = wide(HEADING, 50_000), items = Array(50_000).fill('Write the first point.');
  const list = { id: 'l', type: 'list', items };
  const start = performance.now();
  const notes = [starterNotes(Array(5000).fill(block)), starterNotes(Array(5000).fill(list))];
  const took = performance.now() - start;
  deepEqual(notes.map((each) => each.length), [5000, 5000]);
  deepEqual([notes[0][4999].alone, notes[1][4999].alone], [HEADING_NOTE, LIST_NOTE]);
  notes[0][0].alone = '';
  equal(notes[0][1].alone, HEADING_NOTE);
  ok(took < 3000, `${Math.round(took)} ms`);
});

test('the steps a list of proxies over one wide target spends are kept, so its keys are listed at most twice', () => {
  const target = wide({}, 150_000);
  let listed = 0;
  const proxies = Array.from({ length: 300 }, () => new Proxy(target, {
    ownKeys(t) { listed += 1; return Reflect.ownKeys(t); },
  }));
  deepEqual(starterNotes([HEADING, ...proxies]).map((note) => note.alone), [HEADING_NOTE]);
  ok(listed <= 2, `${listed} listings`);
  listed = 0;
  deepEqual([...starterWords(HEADING, /** @type {never} */ (proxies))], ['Write a heading']);
  ok(listed <= 2, `${listed} listings`);
});
