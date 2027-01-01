import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { unsavedText } from '../src/chrome/unsaved-words.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';
import { ownPage } from '../test-support/own-page.mjs';
import { copyOf, page } from '../test-support/unsaved-copy.mjs';

const heading = { id: 'h1', type: 'heading', level: 1, heading: 'Open', content: 'Open' };

test('Copy my edit after another tab saves takes the heading once, without its old copy', async t => {
  const start = structuredClone(initialPage().sections[0]);
  start.blocks = [heading, start.blocks[1]];
  const p = await ownPage(t, start);
  let copied;
  Object.defineProperty(view.navigator, 'clipboard', { configurable: true, value: {
    async writeText(/** @type {string} */ text) { copied = text; } } });
  await p.write('h1', '', '');
  equal(p.at().value, 'Open');
  p.at().value = 'Closed';
  p.at().dispatchEvent(new view.Event('input', { bubbles: true }));
  await p.key('Escape');
  equal(p.editor.querySelector('[data-block-id=h1] h1').textContent, 'Closed');
  p.s.theirs('Other tab');
  await p.s.settle();
  ok(await p.press(p.byId('copy-edit')));
  equal(copied, 'Closed');
  equal(p.editor.section.blocks[0].content, 'Open');
});

test('a whole page keeps both blocks and both lines of a callout, but each text only once', () => {
  const body = { id: 'p', type: 'paragraph', text: 'Open', content: 'Open' };
  const callout = { id: 'c', type: 'callout', title: 'Closed', text: 'Closed' };
  const now = page({ ...body, text: 'Closed' }, { ...heading, heading: 'Closed' }, callout);
  equal(unsavedText(now, page(heading, body)), 'Closed\n\nClosed\n\nClosed\nClosed');
});

test('copies written together count once, including a plain run and the label of a link', () => {
  equal(copyOf({ type: 'heading', heading: 'Go', text: 'Go', content: [{ type: 'text', value: 'Go' }] }).text, 'Go');
  equal(copyOf({ type: 'paragraph', text: 'Go', content: [{ type: 'text', text: 'Go' }] }).text, 'Go');
  equal(copyOf({ type: 'action', label: 'Go', text: 'Go', href: '/go' }).text, 'Go (/go)');
  equal(copyOf({ type: 'quote', text: 'Go', content: 'Go', attribution: 'Go' }).text, 'Go\nGo');
  equal(copyOf({ type: 'figure', text: 'Go', caption: 'Go', alt: 'Go' }).text, 'Go\nGo');
});

test('a heading inside a column has its own old copy', () => {
  const column = (/** @type {any[]} */ ...blocks) => page({ id: 'col', type: 'columns', columns: [{ blocks }] });
  const was = { id: 'inside', type: 'heading', text: 'Open', content: 'Open' };
  const next = { id: 'next', type: 'paragraph', text: 'Later' };
  const now = column(next, { ...was, heading: 'Closed', text: 'Closed' });
  equal(unsavedText(now, column(was, next)), 'Later\nClosed');
});

test('only the old body of a callout goes, even when a different slot has the same words', () => {
  const was = { type: 'callout', id: 'c', text: 'Open', slots: { body: 'Open', action: { label: 'Open' } } };
  equal(unsavedText(page({ ...was, text: 'Closed' }), page(was)), 'Closed\nOpen');
  equal(was.slots.body, 'Open');
});

test('a different or newly written value stays, even if it is hidden', () => {
  equal(copyOf({ type: 'table', rows: [{ type: 'text', text: 'Go', content: 'Go' }] }).text, 'Go\nGo');
  equal(copyOf({ type: 'action', label: 'Go', binding: { field: 'target', mode: 'link' } },
    { values: { target: '#somewhere' } }).text, 'Go\n#somewhere');
  const changed = { ...heading, heading: 'Closed', content: 'Keep me' };
  equal(unsavedText(page(changed), page(heading)), 'Closed\nKeep me');
  equal(unsavedText(page(changed), page({ ...heading, content: 'Keep me' })), 'Closed\nKeep me');
  equal(unsavedText(page({ ...heading, heading: 'Closed' })), 'Closed\nOpen');
  equal(unsavedText(page({ ...heading, heading: 'Closed' }), page({ ...heading, id: 'other' })), 'Closed\nOpen');
  equal(copyOf({ type: 'paragraph', text: 'Go', content: [{ type: 'link', text: 'Go', href: '/go' }] }).text,
    'Go\nGo (/go)');
});

test('a field and a separate part of the block can say the same thing', () => {
  equal(copyOf({ type: 'callout', title: 'Go', binding: { field: 'body', mode: 'text' } },
    { values: { body: 'Go' } }).text, 'Go\nGo');
  equal(copyOf({ type: 'figure', caption: 'Go', binding: { field: 'picture', mode: 'media' } },
    { values: { picture: { alt: 'Go', src: '/go.png' } } }).text, 'Go\n/go.png\nGo');
});
