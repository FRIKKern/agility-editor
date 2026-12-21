import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanRuns, editorBlock, editorParagraphs, editorRuns, paragraphBody, sameRuns, storedRuns,
} from './editor-runs.js';
import { portableParagraph } from './paragraph-runs.js';

const HREF = 'https://example.org/a';
const RUNS = [{ text: 'One ' }, { text: 'two', italic: true }, { text: ' three', href: HREF },
  { text: '\nfour', italic: true, href: '#top' }];

test('runs go to the editor and back unchanged', () => {
  assert.deepEqual(editorRuns(editorBlock('a', RUNS)), RUNS);
  assert.deepEqual(editorRuns(editorBlock('a', [])), []);
});

test('unknown formatting from the editor loses its mark, never its words', () => {
  const words = (value) => ({ type: 'text', value });
  const block = { type: 'paragraph', content: [{ type: 'strong', children: [words('a')] },
    { type: 'link', href: 'javascript:alert(1)', children: [{ type: 'em', children: [words('b')] }] },
    { type: 'strike', children: [{ type: 'link', href: HREF, children: [words('c')] }] }, { type: 'odd', text: 'd' }] };
  assert.deepEqual(editorRuns(block), [{ text: 'a' }, { text: 'b', italic: true }, { text: 'c', href: HREF },
    { text: 'd' }]);
  const item = (text, more = {}) => ({ content: [words(text)], ...more });
  assert.deepEqual(editorParagraphs({ type: 'list', items: [item('x', { items: [item('y')] }), item('z')] }),
    [[{ text: 'x' }], [{ text: 'y' }], [{ text: 'z' }]]);
  const tasks = [item('x', { checked: false }), item('y', { checked: true })];
  assert.deepEqual(editorParagraphs({ type: 'list', items: tasks })
    .map((runs) => runs.map((run) => run.text).join('')), ['[ ] x', '[x] y']);
  assert.deepEqual(editorParagraphs(editorBlock('a', RUNS)), [RUNS]);
});

test('a paragraph is a plain string unless a word is formatted', () => {
  assert.deepEqual(paragraphBody([{ text: 'a' }, { text: 'b' }]), { text: 'ab' });
  assert.deepEqual(paragraphBody(RUNS), { content: portableParagraph(RUNS) });
});

test('saved runs have no outer space, no empty run and no equal neighbours', () => {
  assert.deepEqual(cleanRuns([{ text: ' ' }, { text: ' a', italic: true }, { text: '' }, { text: 'b', italic: true },
    { text: 'c ' }, { text: '  ', href: HREF }]), [{ text: 'ab', italic: true }, { text: 'c' }]);
  assert.deepEqual(cleanRuns([{ text: ' \n' }]), []);
  assert.ok(sameRuns([{ text: 'a' }, { text: 'b' }], [{ text: 'ab ' }]));
  assert.ok(!sameRuns([{ text: 'a' }], [{ text: 'a', italic: true }]));
});

test('only a paragraph the editor can hold in full gives runs', () => {
  const paragraph = (fields) => storedRuns({ id: 'p', type: 'paragraph', ...fields });
  assert.deepEqual(paragraph({ text: 'a' }), [{ text: 'a' }]);
  assert.deepEqual(paragraph({}), []);
  assert.deepEqual(paragraph({ content: portableParagraph(RUNS) }), RUNS);
  assert.equal(paragraph({ content: 'placeholder' }), undefined);
  assert.equal(paragraph({ heading: 'h', text: 'a' }), undefined);
  assert.equal(paragraph({ content: [{ type: 'text', text: 'a' }] }), undefined);
  assert.equal(storedRuns({ type: 'heading', text: 'a' }), undefined);
  const bold = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'strong' }] }] }] };
  assert.equal(paragraph({ content: bold }), undefined);
});
