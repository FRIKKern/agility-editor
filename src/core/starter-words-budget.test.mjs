import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

/** How many times the module and those it uses have listed or read an object's keys. */ let reads = 0;
/** The module, with its reads counted: the built-ins are taken at load, so they are replaced only then. */
async function counted() {
  const { getOwnPropertyDescriptor: read, ownKeys } = Reflect, { getOwnPropertyDescriptor } = Object;
  Object.assign(Reflect, {
    getOwnPropertyDescriptor(target, key) { reads += 1; return read(target, key); },
    ownKeys(target) { reads += 1; return ownKeys(target); },
  });
  Object.getOwnPropertyDescriptor = (target, key) => { reads += 1; return getOwnPropertyDescriptor(target, key); };
  try { return await import('./starter-words.js'); } finally {
    Object.assign(Reflect, { getOwnPropertyDescriptor: read, ownKeys });
    Object.getOwnPropertyDescriptor = getOwnPropertyDescriptor;
  }
}
const { starterNotes, starterWords } = await counted();

const HEADING = { id: 'h', type: 'heading', heading: 'Write a heading' };
const HEADING_NOTE = 'Heading “Write a heading” still says its starter words.';
const LIST_NOTE = 'List “First point” still says its starter words.';

/** A copy of `base` with `count` more own keys. @param {object} base @param {number} count */
function wide(base, count) {
  /** @type {Record<string, unknown>} */ const out = { ...base };
  for (let i = 0; i < count; i++) out[`k${i}`] = i;
  return out;
}

test('a wide block or a long list repeated a thousand times is read and noted once per call', () => {
  const USES = 1000, KEYS = 1000;
  const list = { id: 'l', type: 'list', items: Array(KEYS).fill('First point') };
  for (const [block, note] of /** @type {const} */ ([[wide(HEADING, KEYS), HEADING_NOTE], [list, LIST_NOTE]])) {
    const [once, often] = [1, USES].map((uses) => {
      reads = 0;
      const notes = starterNotes(Array(uses).fill(block));
      return { reads, notes };
    });
    ok(once.reads > KEYS, `the count sees the block: ${once.reads} reads`);
    // Each use more is one more place in the list of blocks, which is read twice.
    const more = often.reads - once.reads;
    ok(more <= 2 * (USES - 1), `${more} more reads for ${USES} uses than for one`);
    equal(often.notes.length, USES);
    equal(often.notes[USES - 1].alone, note);
    often.notes[0].alone = '';
    equal(often.notes[1].alone, note, 'each note is a copy of its own');
  }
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
