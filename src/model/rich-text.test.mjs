import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFieldValue as format } from './field-format.js';
import { richText } from './rich-text.js';

const PARAGRAPH = Object.freeze([
  { type: 'text', value: 'Two clay tiles ' },
  { type: 'text', value: 'cooled', marks: ['em'] },
  { type: 'link', href: 'https://example.test', content: [{ type: 'text', value: ' on the shelf.' }] },
]);

test('portable-doc text nodes read their string value, inside marks, links and blocks', () => {
  assert.equal(richText(PARAGRAPH), 'Two clay tiles cooled on the shelf.');
  assert.equal(richText({ content: PARAGRAPH }), 'Two clay tiles cooled on the shelf.');
  const blocks = { blocks: [{ content: PARAGRAPH }, { content: [{ type: 'text', value: 'Next.' }] }] };
  assert.equal(richText(blocks).trim(), 'Two clay tiles cooled on the shelf. Next.');
  for (const surface of /** @type {const} */ (['web', 'email', 'tui'])) {
    for (const type of /** @type {const} */ (['rich-text', 'portableDoc'])) {
      assert.equal(format({ content: PARAGRAPH }, { type }, surface), 'Two clay tiles cooled on the shelf.');
    }
  }
});

test('every older shape reads as before, and an older words key wins over value', () => {
  assert.equal(richText('Plain'), 'Plain');
  assert.equal(richText([{ text: ' One' }, { text: 'word ', marks: ['em'] }, { text: '& two' }]), ' Oneword & two');
  assert.equal(richText({ heading: 'Head', text: 'Not read' }), 'Head');
  assert.equal(richText([{ inline: ['a'] }, { runs: [{ text: 'b' }] }, { children: [{ text: 'c' }] }]), 'abc');
  assert.equal(richText([{ type: 'text', text: 'Text key', value: 'Value' }, { text: ' run' }]), 'Text key run');
  assert.equal(richText([{ type: 'text', content: [{ text: 'Content' }], value: 'Value' }]), 'Content');
  assert.equal(richText({ type: 'text', blocks: [{ text: 'Block' }], value: 'Value' }).trim(), 'Block');
});

test('a text node\'s and inline code\'s value is words: a field\'s, an untyped or another type\'s value is not', () => {
  const values = [{ value: 'Untyped' }, { type: 'arrayOf', value: ['x'] }, { type: 'Text', value: 'Case' },
    { type: 'text ', value: 'Spaced' }, { type: ['text'], value: 'Listed type' }];
  assert.equal(richText(values), '');
  assert.equal(richText([{ type: 'code', value: 'let x' }]), 'let x');
});

test('the words come back as plain text, for the surface to escape', () => {
  const value = '<img src=x onerror=alert(1)> & "q"';
  assert.equal(richText([{ type: 'text', value }]), value);
  assert.equal(format([{ type: 'text', value }], { type: 'rich-text' }), value);
});

test('text nodes never run a getter and skip non-string values, holes and inherited keys', () => {
  const getter = { type: 'text' };
  Object.defineProperty(getter, 'value', { get: () => assert.fail('read value accessor'), enumerable: true });
  const typed = { value: 'Typed by a getter' };
  Object.defineProperty(typed, 'type', { get: () => assert.fail('read type accessor'), enumerable: true });
  const hidden = { type: 'text' };
  Object.defineProperty(hidden, 'value', { value: 'Not enumerable', enumerable: false });
  const inherited = Object.create({ type: 'text', value: 'Inherited' });
  const half = Object.assign(Object.create({ value: 'Inherited value' }), { type: 'text' });
  const nonStrings = [1, 1n, true, null, undefined, Symbol('s'), { text: 'Nested' }, ['Listed'], () => 'Called',
    new String('Boxed')].map((value) => ({ type: 'text', value }));
  assert.equal(richText([getter, typed, hidden, inherited, half, ...nonStrings]), '');
  const sparse = [{ type: 'text', value: 'A' }, , { type: 'text', value: 'B' }];
  sparse.length = 6;
  assert.equal(richText(sparse), 'AB');
  assert.equal(richText({ blocks: sparse }).trim(), 'A B', 'a hole is no block, so it adds no space');
});

test('a text node in a cycle is read once per path, and an empty value adds nothing', () => {
  const node = { type: 'text', value: 'Again' };
  const loop = { content: /** @type {unknown[]} */ ([node]) };
  loop.content.push(loop, node);
  assert.equal(richText(loop), 'AgainAgain');
  assert.equal(richText([{ type: 'text', value: '' }, { type: 'text', value: ' ' }]), ' ');
  let deep = /** @type {unknown} */ ({ type: 'text', value: 'Deep' });
  for (let index = 0; index < 4000; index++) deep = { content: [deep] };
  assert.equal(richText(deep), 'Deep');
});
