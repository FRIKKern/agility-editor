// What somebody else did to a part of a block, and whether it is still there in what the author puts in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { theirsLost, withoutTheirs } from './theirs-lost.js';

const [oil, wick, match] = ['Oil', 'Wick', 'Match'], done = { text: 'Oil', checked: true };
const linked = { content: [{ type: 'text', value: 'Oil', marks: [{ type: 'link', href: 'https://example.org' }] }] };
const nested = { text: 'Oil', items: ['Lamp oil'] };
/** @type {[string, unknown[], unknown[], unknown[], boolean][]} what, without theirs, theirs, the author's, lost */
const ITEMS = [
  ['nobody else did anything', [oil, wick], [oil, wick], ['Door'], false],
  ['their word stands, and the author changes another', [oil, wick], ['Oil y', wick], ['Oil y', 'My wick'], false],
  ['their word goes', [oil, wick], ['Oil y', wick], ['Oil x', wick], true],
  ['the first word is back', [oil, wick], ['Oil y', wick], [oil, wick], true],
  ['their word stands, and the one it replaced comes back beside it', [oil, wick], ['Oil y', wick], ['Oil y', oil],
    true],
  ['the tick they set goes', [oil, wick], [done, wick], [oil, 'My wick'], true],
  ['the tick they set stands', [oil, wick], [done, wick], [done, 'My wick'], false],
  ['the link they made goes', [oil, wick], [linked, wick], [oil, 'My wick'], true],
  ['the list they put under it goes', [oil, wick], [nested, wick], [oil, 'My wick'], true],
  ['of two alike one more goes', [oil], [oil, oil], [oil], true],
  ['of two alike they deleted one, and it is back', [oil, oil, wick], [oil, wick], [oil, oil, 'My wick'], true],
  ['of two alike they deleted one, and the author wrote in one', [oil, oil, wick], [oil, wick],
    [oil, 'My oil', wick], true],
  ['the item they deleted comes back', [oil, wick], [wick], [oil, 'My wick'], true],
  ['the item they deleted comes back with other words', [oil, wick], [wick], ['Lamp oil', wick], true],
  ['the item they deleted stays away', [oil, wick, match], [wick, match], [wick], false],
  ['what they added stands', [oil, wick], [oil, wick, match], [oil, 'My wick', match], false],
  ['what they added goes', [oil, wick], [oil, wick, match], [oil, 'My wick'], true],
  ['only their order goes', [oil, wick], [wick, oil], [oil, wick], true],
  ['their order goes, and the author has changed a word', [oil, wick], [wick, oil], ['Oil x', wick], true],
  ['their order stands', [oil, wick], [wick, oil], [wick, oil, match], false],
  ['they moved and added, and only the order goes', [oil, wick], [wick, oil, match], [oil, wick, match], true],
  ['they moved and added, and the author has changed a word in the old order', [oil, wick], [wick, oil, match],
    ['Oil x', wick, match], true],
  ['they moved and changed a word, and only the order goes', [oil, wick], [wick, 'Oil y'], ['Oil y', 'My wick'], true],
  ['the author moves items that nobody else moved', [oil, wick, match], ['Oil y', wick, match], ['Oil y', match, wick],
    false]];
for (const [what, began, theirs, mine, lost] of ITEMS) test(`items: ${what}`, () => {
  assert.equal(theirsLost('items', began, theirs, mine), lost);
});

const q = (/** @type {string | undefined} */ id, /** @type {string} */ prompt, more = {}) =>
  ({ id, type: 'text', prompt, ...more });
const [name, town] = [q('q1', 'Name'), q('q2', 'Town')], agent = q('q1', 'Agent');
/** @type {[string, unknown[], unknown[], unknown[], boolean][]} */
const QUESTIONS = [
  ['their word stands, and the author changes another', [name, town], [agent, town], [agent, q('q2', 'Village')],
    false],
  ['their word goes', [name, town], [agent, town], [q('q1', 'Agents'), town], true],
  ['the choices they changed go', [name, town], [q('q1', 'Name', { options: ['a'] }), town], [q('q1', 'Name x'), town],
    true],
  ['the type they chose goes', [name, town], [{ ...name, type: 'yesno' }, town], [q('q1', 'Name x'), town], true],
  ['that it must be answered goes', [name, town], [name, { ...town, required: true }], [agent, town], true],
  ['their choices and the author’s words both stand', [name, town], [q('q1', 'Name', { options: ['a'] }), town],
    [q('q1', 'Name x', { options: ['a'] }), town], false],
  ['the question they deleted comes back', [name, town], [town], [name, q('q2', 'Village')], true],
  ['the question they added goes', [name, town], [name, town, q('q3', 'Street')], [name, q('q2', 'Village')], true],
  ['their order goes', [name, town], [town, name], [name, q('q2', 'Village')], true],
  ['their order stands', [name, town], [town, name], [q('q2', 'Village'), name], false],
  ['the author deletes a question that somebody else has changed', [name, town], [agent, town], [town], true],
  ['an id is missing, and their word stands', [q(undefined, 'Name'), town], [q(undefined, 'Agent'), town],
    [q(undefined, 'Agent'), q('q2', 'Village')], false],
  ['an id is missing, and their word goes', [q(undefined, 'Name'), town], [q(undefined, 'Agent'), town],
    [q(undefined, 'Agents'), town], true],
  ['an id is used twice, and their word stands', [name, q('q1', 'Town')], [agent, q('q1', 'Town')],
    [agent, q('q1', 'Village')], false],
  ['no ids, and the author adds a question too', [{ prompt: 'A' }], [{ prompt: 'T' }],
    [{ prompt: 'T' }, { prompt: 'M' }], false],
  ['no ids, and the question they added goes', [{ prompt: 'A' }], [{ prompt: 'A' }, { prompt: 'T' }],
    [{ prompt: 'M' }], true],
  ['no ids, and the question they deleted comes back', [{ prompt: 'A' }, { prompt: 'B' }], [{ prompt: 'B' }],
    [{ prompt: 'A' }, { prompt: 'B' }], true],
  ['no ids, and their order goes', [{ prompt: 'A' }, { prompt: 'B' }], [{ prompt: 'B' }, { prompt: 'A' }],
    [{ prompt: 'A' }, { prompt: 'M' }], true],
  ['no ids, and what they changed beside the words goes', [{ prompt: 'A' }], [{ prompt: 'A', required: true }],
    [{ prompt: 'M' }], true]];
for (const [what, began, theirs, mine, lost] of QUESTIONS) test(`questions: ${what}`, () => {
  assert.equal(theirsLost('questions', began, theirs, mine), lost);
});

test('any other part: one value', () => {
  assert.ok(theirsLost('heading', 'Title', 'Lamp', 'Lamp post'));
  assert.ok(!theirsLost('heading', 'Title', 'Lamp', 'Lamp'));
  assert.ok(!theirsLost('heading', 'Title', 'Title', 'Lamp'));
  assert.ok(theirsLost('heading', undefined, 'Lamp', 'Door'));
  assert.ok(theirsLost('items', undefined, ['Oil'], ['Wick']));
});

/** @type {[string, string, unknown, unknown, unknown, unknown][]} what, part, without theirs, stored, with the author's
 * step, and that without theirs */
const OWN = [
  ['the author’s words take the place of theirs', 'heading', 'Lamp notes', 'Lamp', 'Door', 'Door'],
  ['nothing goes in', 'heading', 'Lamp notes', 'Lamp', 'Lamp', 'Lamp notes'],
  ['the author writes in another item', 'items', [oil, wick], ['Oil y', wick], ['Oil y', 'Mine'], [oil, 'Mine']],
  ['the author writes over theirs', 'items', [oil, wick], ['Oil y', wick], ['Mine', wick], ['Mine', wick]],
  ['the author adds an item', 'items', [oil], ['Oil y'], ['Oil y', 'Mine'], ['Mine', oil]],
  ['theirs is added, and the author takes another out', 'items', [oil, wick], [oil, wick, match], [oil, match], [oil]],
  ['in another question', 'questions', [{ id: 'a', prompt: 'A' }, { id: 'b', prompt: 'B' }],
    [{ id: 'a', prompt: 'T' }, { id: 'b', prompt: 'B' }], [{ id: 'a', prompt: 'T' }, { id: 'b', prompt: 'M' }],
    [{ id: 'a', prompt: 'A' }, { id: 'b', prompt: 'M' }]],
  ['in the same question’s other box', 'questions', [{ id: 'a', prompt: 'A', placeholder: 'x' }],
    [{ id: 'a', prompt: 'T', placeholder: 'x' }], [{ id: 'a', prompt: 'T', placeholder: 'M' }],
    [{ id: 'a', prompt: 'A', placeholder: 'M' }]],
  ['questions without ids can’t be told apart', 'questions', [{ prompt: 'A' }], [{ prompt: 'T' }], [{ prompt: 'M' }],
    [{ prompt: 'M' }]],
  ['no ids, and theirs stands beside the author’s', 'questions', [{ prompt: 'A' }, { prompt: 'B' }],
    [{ prompt: 'T' }, { prompt: 'B' }], [{ prompt: 'T' }, { prompt: 'M' }], [{ prompt: 'A' }, { prompt: 'M' }]],
  ['no ids, and the author adds a question', 'questions', [{ prompt: 'A' }], [{ prompt: 'T' }],
    [{ prompt: 'T' }, { prompt: 'M' }], [{ prompt: 'A' }, { prompt: 'M' }]],
  ['the parts of a card', 'slots', { body: 'A', title: 'B' }, { body: 'T', title: 'B' }, { body: 'T', title: 'M' },
    { body: 'A', title: 'M' }],
];
for (const [what, part, was, now, next, left] of OWN) test(`the author’s own step is worked in: ${what}`, () => {
  assert.deepEqual(withoutTheirs(part, was, now, next), left);
});
