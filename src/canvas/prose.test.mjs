import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildHeading, buildProse } from './prose.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('each unit of canvas prose sets its own text direction', () => {
  const { document } = new JSDOM('').window;
  const heading = buildHeading(document, { id: 'h', type: 'heading', heading: 'جولات الربيع' }, '');
  const paragraph = buildProse(document, { id: 'p', type: 'paragraph', text: 'Spring starts in مارس.' }, '');
  const callout = buildProse(document, { id: 'n', type: 'callout', title: 'جولات الربيع', text: 'Meet here.' }, '');
  const list = buildProse(document, { id: 'l', type: 'list', items: ['סיורי אביב', 'Meet here.'] }, '');

  assert.equal(heading.dir, 'auto');
  assert.equal(paragraph.dir, 'auto');
  assert.equal(callout.hasAttribute('dir'), false, 'the card keeps its own layout');
  assert.deepEqual([...callout.children].map((line) => [line.getAttribute('dir'), line.textContent]), [
    ['auto', 'جولات الربيع'], ['auto', 'Meet here.'],
  ]);
  const items = [...list.querySelectorAll('li > [dir]')];
  assert.deepEqual(items.map((line) => [line.getAttribute('dir'), line.textContent]), [
    ['auto', 'סיורי אביב'], ['auto', 'Meet here.'],
  ]);
});
