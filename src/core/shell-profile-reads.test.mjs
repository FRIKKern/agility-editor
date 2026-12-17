import assert from 'node:assert/strict';
import test from 'node:test';
import { planShellSwitch } from './shell-profile.js';

const heading = { id: 'title', type: 'heading', heading: 'Ferry schedule' };
const note = { id: 'note', type: 'paragraph', text: 'Depart at dawn.' };
const doc = { blocks: [heading, { id: 'group', type: 'cards', blocks: [note] }] };
const warnings = (/** @type {unknown} */ value) => planShellSwitch(value, 'page-builder', 'word-doc').warnings;

/** @param {object} proto @param {string | number} key @param {unknown} value @param {() => unknown} read */
function lured(proto, key, value, read) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try {
    return read();
  } catch (error) {
    return error;
  } finally {
    delete proto[key];
  }
}

test('an inherited key never adds a warning or a list', () => {
  const clean = warnings(doc);
  assert.deepEqual(clean.map(({ code, blockId }) => `${code} ${blockId}`), ['block-kind-unavailable group']);
  const lures = { binding: { field: 'story.title' }, type: 'section', sections: [{ id: 's', blocks: [] }],
    blocks: [note] };
  for (const [key, value] of Object.entries(lures)) {
    assert.deepEqual(lured(Object.prototype, key, value, () => warnings(doc)), clean, key);
  }
});

test('a hole is no block, even with an index on Array.prototype', () => {
  for (const [blocks, hole] of /** @type {const} */ ([[[heading, , note], 1], [[heading, note, ,], 2]])) {
    const refused = new RegExp(`^TypeError: Expected an identified block at doc\\.blocks\\[${hole}\\]$`);
    assert.throws(() => warnings({ blocks }), refused);
    assert.match(String(lured(Array.prototype, hole, note, () => warnings({ blocks }))), refused);
  }
});

test('a getter never runs, a get trap is never read, and an unreadable document is refused', () => {
  let runs = 0;
  const getter = { get blocks() { runs += 1; return [note]; } };
  assert.throws(() => warnings(getter), /^TypeError: Expected an ordered list at doc\.blocks$/);
  const id = { type: 'paragraph', get id() { runs += 1; return 'note'; } };
  assert.throws(() => warnings({ blocks: [id] }), /^TypeError: Expected a block id and type at doc\.blocks\[0\]$/);
  /** @param {any} value @returns {any} */
  const trap = (value) => new Proxy(value, { get() { runs += 1; throw new Error('trap'); } });
  assert.deepEqual(warnings(trap({ blocks: trap([heading, trap(doc.blocks[1])]) })), warnings(doc));
  assert.equal(runs, 0);

  const sealed = new Proxy(doc, { ownKeys() { throw new Error('trap'); } });
  assert.throws(() => warnings(sealed), /^TypeError: Expected a Universal Block document$/);
  const list = new Proxy([heading], { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  assert.throws(() => warnings({ blocks: list }), /^TypeError: Expected an ordered list at doc\.blocks$/);
});
