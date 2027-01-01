import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const italic = { type: 'italic' }, link = { type: 'link', href: 'https://example.org/boats' };
const textBlock = item => ({ blocks: [item] });
const paragraph = item => ({ blocks: [{ type: 'paragraph', content: [item] }] });
const text = 'The first boats.';
const next = (shape, mark) => ({ content: shape({ type: 'text', text, marks: [mark] }) });

async function article(t, body, panel = true) {
  const me = await slow(t, [{ id: 'h1', type: 'heading', level: 1, heading: 'Nets and boats' },
    { id: 'p1', type: 'paragraph', ...body }]);
  if (panel) {
    const aside = view.document.createElement('aside');
    view.document.body.append(aside);
    const details = mountBindingPanel(me.editor, aside);
    t.after(() => details.destroy());
    await quiet();
  }
  return me;
}

async function write(me, key = 'Enter') {
  me.editor.focusBlock('h1');
  await quiet();
  await me.key(key);
  await me.type('!');
  me.box().setSelectionRange(4, 4);
  await me.key('Enter');
  equal(me.waiting(), 1);
  await me.type('We row');
  equal(me.box().value, 'Nets and boats!\nWe row');
}

async function named(me) {
  await me.answer();
  await later(80);
  equal(me.texts()[0], 'Nets and boats!');
  const line = [...me.editor.querySelectorAll('[data-slot=agility-said-line] > div')]
    .filter(node => !node.closest('[hidden]')).map(node => node.textContent).join(' ');
  match(line, /Not written: “We row”/);
  match(me.said(), /Not written: “We row”/);
}

for (const shape of [textBlock, paragraph]) for (const mark of [italic, link, { type: 'code' }]) {
  for (const panel of [true, false]) {
    test(`Enter in the title names the words before ${shape.name} with ${mark.type}, panel ${panel}`, async t => {
      const body = next(shape, mark), me = await article(t, body, panel);
      await write(me);
      await named(me);
      deepEqual(me.editor.section.blocks[1].content, body.content);
    });
  }
}

test('a late no keeps the title and next words together for another try', async t => {
  const me = await article(t, next(textBlock, link));
  await write(me);
  me.fail('no');
  await me.answer();
  deepEqual(me.boxes(), ['Nets and boats!\nWe row']);
  equal(me.texts()[0], 'Nets and boats');
});

test('F2 in the title also names words before a formatted paragraph', async t => {
  const me = await article(t, next(paragraph, italic));
  await write(me, 'F2');
  await named(me);
});

test('the app handles an explicit edit request and the canvas names words typed after Enter', async t => {
  const me = await article(t, next(textBlock, link), false), requests = [];
  me.editor.addEventListener('bp-agility:edit-block', event => {
    requests.push(event.detail.id);
    event.preventDefault();
  });
  await write(me);
  await named(me);
  deepEqual(requests, []);
  me.editor.focusBlock('p1');
  await quiet();
  await me.key('F2');
  deepEqual(requests, ['p1']);
});

test('a paragraph filled from a field names the words after Enter', async t => {
  const me = await article(t, { text, binding: { field: 'intro', mode: 'text' } });
  await write(me);
  await named(me);
  match(me.said(), /filled from a field/);
});

test('a plain paragraph takes the words after Enter at its start', async t => {
  const me = await article(t, { text });
  await write(me);
  await me.answer();
  deepEqual(me.boxes(), ['We row' + text]);
});
