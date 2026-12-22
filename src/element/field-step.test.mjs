// The one opening for a paragraph that goes back to a plain string, and that every earlier caller's step is as it was.
import assert from 'node:assert/strict';
import test from 'node:test';
import { portableParagraph } from '../model/paragraph-runs.js';
import { applyFieldStep } from './field-step.js';

const content = portableParagraph([{ text: 'Soft', italic: true }]), other = portableParagraph([{ text: 'New' }]);
const section = (block) => /** @type {any} */ ({ id: 's', blocks: [{ id: 'p', type: 'paragraph', ...block }] });
const op = (fields) => /** @type {any} */ ({ op: 'paragraph-content', id: 'p', ...fields });
const step = (block, set, extra = {}, local = true, replay = false) =>
  applyFieldStep(section(block), op({ set, ...extra }), local, replay);
const only = (result) => result.section.blocks[0];

test('formatting taken off leaves text alone, and the inverse puts the content back', () => {
  const done = step({ content }, { text: 'Soft' });
  assert.deepEqual(only(done), { id: 'p', type: 'paragraph', text: 'Soft' });
  const back = applyFieldStep(done.section, op(done.inverse), true, true);
  assert.deepEqual(only(back), { id: 'p', type: 'paragraph', content });
});

test('earlier callers: content, tone and the refusals are as before', () => {
  assert.deepEqual(only(step({ text: 'Old' }, { content: other })), { id: 'p', type: 'paragraph', content: other });
  assert.equal(only(step({ text: 'Old' }, { tone: 'lead' }, { tone: true })).tone, 'lead');
  for (const [block, set, extra] of [
    [{ text: 'Old' }, { text: 'New', content: other }],
    [{ text: 'Old' }, { content: portableParagraph([{ text: ' ' }]) }],
    [{ text: 'Old' }, {}], [{ text: 'Old' }, { content: other, level: 1 }],
    [{ text: 'Old' }, { tone: 'odd' }, { tone: true }],
    [{ text: 'Old', binding: { field: 'a' } }, { content: other }],
    [{ content }, { text: ' ' }], [{ content }, { text: 1 }], [{ binding: { field: 'a' } }, { text: 'New' }],
  ]) assert.throws(() => step(block, set, extra), /Invalid paragraph edit/, JSON.stringify(set));
  assert.throws(() => step({ text: 'Old' }, { content: other }, {}, false), /Local edit only/);
  assert.throws(() => step({ content }, { text: 'New' }, {}, false), /Local edit only/);
});
