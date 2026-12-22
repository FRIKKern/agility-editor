// What is in a stored page and doesn't reach readers never reaches the list, and the last line says that it is there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { publishChanges, UNSEEN } from '../src/chrome/publish-changes.js';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { stored } from '../test-support/barkpark-publish.mjs';

const page = () => /** @type {any} */ (stored(fullPage()));
/** @param {(content: any, version: any) => void} change @param {(content: any) => void} [first] */
function changes(change, first = () => {}) {
  const before = page();
  first(before.content);
  const after = structuredClone(before);
  change(after.content, after);
  return /** @type {any[]} */ (publishChanges(before, after));
}
const lines = (/** @type {any[]} */ list) => list.map(({ kind, what, from, to, note = '' }) =>
  [kind, what, from, to, note]);
/** A page where only this block is in the first section, and then with `next` in its place. */
const block = (/** @type {any} */ was, /** @type {any} */ next) => changes(({ sections }) => {
  sections[0].blocks[1] = { id: 'p1', ...next };
}, ({ sections }) => { sections[0].blocks[1] = { id: 'p1', ...was }; });
const OLD = 'Start with a shape. See how it fits on a wide or compact page.';

test('nested blocks: what readers get is there, and what they don’t get isn’t', () => {
  const nested = (/** @type {any} */ more, /** @type {any} */ action) => ({ type: 'expandable', summary: 'More',
    blocks: [
    { id: 'nh', type: 'heading', text: 'Visible', label: 'SECRET label' },
    { id: 'np', type: 'paragraph', text: 'Public', title: 'SECRET title', body: 'SECRET body', ...more },
    { id: 'na', type: 'action', label: 'Go', href: 'https://example.org/a', ...action }] });
  const [row, ...rest] = block(nested({}, {}),
    nested({ text: 'Public now' }, { label: 'Leave', href: 'https://b.example' }));
  assert.match(row.from, /Visible\n[^]*Public\n[^]*Go/);
  assert.match(row.to, /Public now[^]*Leave/);
  assert.match(row.note, /another link/);
  assert.deepEqual(rest, []);
  assert.doesNotMatch(JSON.stringify(row), /SECRET|https/);
  assert.deepEqual(lines(block(nested({}, {}), nested({ title: 'SECRET other' }, {}))),
    [['unseen', UNSEEN, '', '', '']]);
});

test('a field shows where a block is filled from it, and only there', () => {
  const start = (/** @type {any} */ content) => {
    content.fields = [{ name: 'headline', title: 'Headline', type: 'string' }];
    content.values = { headline: 'From the field', spare: 'SECRET' };
  };
  const bind = (/** @type {any} */ { sections }) => {
    sections[0].blocks[1].binding = { field: 'headline', mode: 'text' };
  };
  assert.deepEqual(lines(changes(bind, start)), [['changed', 'Paragraph “From the field”', OLD, 'From the field', '']]);
  const filled = (/** @type {any} */ content) => { start(content); bind(content); };
  assert.deepEqual(lines(changes((content) => { content.values.headline = 'Another'; }, filled)),
    [['changed', 'Paragraph “Another”', 'From the field', 'Another', '']]);
  assert.deepEqual(lines(changes((content) => { content.values.spare = 'SECRET too'; }, filled)),
    [['unseen', UNSEEN, '', '', '']]);
  const [gone] = changes((content) => { content.values.headline = ''; }, filled);
  assert.deepEqual([gone.kind, gone.from, gone.to], ['removed', 'From the field', '']);
  // The live page shows the block's own words for a number or a switch, so that is what the list says.
  for (const value of [0, false]) {
    const [own] = changes((content) => { content.values.headline = value; }, filled);
    assert.deepEqual([own.from, own.to], ['From the field', OLD]);
  }
});

test('the last line is there also when something else is said, and once', () => {
  const list = changes((content) => {
    content.sections[0].blocks[1].text = 'New words';
    content.sections[0].blocks[1].note = 'SECRET';
    content.internal = 'SECRET';
  });
  assert.deepEqual(list.map(({ kind }) => kind), ['changed', 'unseen']);
  assert.equal(changes((content) => { content.sections[0].blocks[1].text = 'New words'; }).length, 1);
  assert.deepEqual(lines(changes((content) => { content.sections[1].layout.grid = { row: 'token:row.m',
    gap: 'token:gap.m' }; })), [['unseen', UNSEEN, '', '', '']], 'another spelling of the same');
});
