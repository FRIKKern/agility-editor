import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { asks } from '../test-support/held-saves.mjs';

test('a save cannot unlock steps, history or typing on an unsupported contract', async t => {
  const me = await asks(t), { editor } = me;
  const write = text => editor.apply({ op: 'patch-block', id: 'p1', set: { text } });
  for (const step of [() => write('One'), () => write('Two'), me.undo]) {
    ok(step());
    await me.settle();
  }
  equal(me.words()[1], 'One');
  ok(editor.canRedo());
  const rev = editor.rev;
  editor.contract = '0.3';
  editor.setAttribute('draft-saving', 'save');
  const taken = [];
  for (const step of [me.redo, me.undo, () => write('Three')]) {
    taken.push(step(), me.waiting());
    await me.settle();
  }
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.settle();
  deepEqual([taken, editor.rev, me.words()[1]], [[false, 0, false, 0, false, 0], rev, 'One']);
  equal(editor.querySelector('[data-slot=agility-publish] small').textContent, 'The editor is read-only');
  editor.removeAttribute('contract');
  ok(me.redo());
  await me.settle();
  equal(me.words()[1], 'Two');
});

test('an empty contract leaves the open words selected for copying, through the end of a save', async t => {
  const me = await asks(t), { editor } = me;
  await me.open('p1');
  await me.type(' mine');
  const box = me.box();
  box.select();
  editor.setAttribute('draft-saving', 'save');
  editor.contract = '';
  await me.type('x');
  editor.removeAttribute('draft-saving');
  await me.type('y');
  ok(me.box() === box && !box.disabled);
  equal(box.value.slice(box.selectionStart, box.selectionEnd), 'Another paragraph mine');
  equal(me.waiting(), 0);
  equal(me.words()[1], 'Another paragraph');
});

test('a supported contract still takes letters during a save', async t => {
  const me = await asks(t), { editor } = me;
  editor.contract = '0.2';
  editor.accept = async () => ({ rev: 'next', field_revs: {} });
  editor.setAttribute('draft-saving', 'save');
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.settle();
  equal(editor.rev, 'next');
  equal(me.words()[1], 'Another paragraph!');
});
