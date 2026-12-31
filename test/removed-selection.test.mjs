import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { slow, quiet } from '../test-support/slow-app.mjs';
import { propose } from './agent-briefs.mjs';

const three = ['a', 'b', 'c'];
const blocks = ['first', ...three, 'last'].map(id => ({ id, type: 'paragraph', text: id }));
const remove = id => ({ op: 'remove-block', id });
const add = { op: 'insert-after', afterId: 'first', block: { id: 'new', type: 'heading', level: 2, heading: 'Title' } };

async function page(t, contract) {
  const me = await slow(t, blocks), { editor } = me;
  editor.docId = 'home';
  editor.contract = contract;
  const choices = [], errors = [], sent = [];
  editor.addEventListener('bp-agility:select', e => choices.push(e.detail.ids));
  editor.addEventListener('bp-agility:error', e => errors.push(e.detail.message));
  const gate = Promise.withResolvers();
  function ask(ops, target, late, yes, proposal = false) {
    let label = 'Edit';
    if (proposal) {
      const review = editor.reviewProposal(propose(...ops));
      ok(review.ok);
      ({ ops, label } = review.review);
    }
    const reply = () => {
      if (!yes) throw new Error('Not allowed');
      return { rev: String(sent.length), field_revs: {} };
    };
    editor.accept = batch => {
      sent.push(batch);
      return late ? gate.promise.then(reply) : reply();
    };
    if (target) editor.apply(ops, label, target);
    else editor.apply(ops, label);
    equal(sent.length, 1);
  }
  return { ...me, ask, choices, errors, count: () => editor.querySelector('[data-slot=agility-count]').textContent,
    async answer() { gate.resolve(); await quiet(); } };
}

for (const contract of ['0.1', '0.2']) {
  for (const proposal of [false, true]) for (const target of ['', 'new']) for (const late of [false, true])
  for (const yes of [true, false]) for (const [n, gone] of [[1, 1], [3, 1], [3, 2], [3, 3]]) {
    const how = [contract, proposal ? 'proposal' : 'apply', target || 'no target', late ? 'late' : 'now'];
    test(`${how.join(', ')}, ${yes ? 'yes' : 'no'} to removing ${gone} of ${n}`, async t => {
      const { editor, ask, answer, choices, errors, count } = await page(t, contract);
      const ids = three.slice(0, n), cut = ids.slice(0, gone);
      editor.select(ids);
      ask([...cut.map(remove), ...(target ? [add] : [])], target, late, yes, proposal);
      if (late) deepEqual(editor.selected, ids);
      await answer();
      deepEqual(errors, yes ? [] : ['Not allowed']);
      deepEqual(editor.section.blocks.map(b => b.id),
        ['first', ...(yes && target ? [target] : []), ...three.slice(yes ? gone : 0), 'last']);
      const left = !yes ? ids : target ? [target] : ids.slice(gone);
      deepEqual(editor.selected, left);
      deepEqual(choices, yes ? [ids, left] : [ids]);
      if (n > 1) equal(count(), left.length > 1 ? `${left.length} blocks selected`
        : left.length ? '1 block selected' : 'No blocks selected');
    });
  }

  for (const target of ['', 'new']) for (const yes of [true, false]) {
    test(`${contract}, ${target || 'no target'}: keep the later selection on ${yes ? 'yes' : 'no'}`, async t => {
      const { editor, ask, answer, count } = await page(t, contract);
      editor.select(['a']);
      ask([remove('a'), ...(target ? [add] : [])], target, true, yes);
      editor.select(['a', 'last']);
      await answer();
      deepEqual(editor.selected, yes ? ['last'] : ['a', 'last']);
      equal(count(), yes ? '1 block selected' : '2 blocks selected');
    });

    test(`${contract}, ${target || 'no target'}: the author returned to the text before ${yes ? 'yes' : 'no'}`, async t => {
      const { editor, ask, answer, open, box, type, caret } = await page(t, contract);
      await open('last');
      const text = box();
      editor.select(['a']);
      ask([remove('a'), ...(target ? [add] : [])], target, true, yes);
      editor.select(['last']);
      text.setSelectionRange(2, 2);
      await type('Z');
      await answer();
      deepEqual(editor.selected, ['last']);
      deepEqual(caret(), ['last', 'laZst', 3, 3]);
      ok(box() === text);
    });

    test(`${contract}, ${target || 'no target'}: open another text while waiting for ${yes ? 'yes' : 'no'}`, async t => {
      const { editor, ask, answer, open, press, caret } = await page(t, contract);
      editor.select(['a']);
      ask([remove('a'), ...(target ? [add] : [])], target, true, yes);
      t.mock.timers.enable({ apis: ['setTimeout'] });
      try {
        await open('last');
        await press('Z');
        await answer();
        t.mock.timers.tick(60);
        await quiet();
      } finally { t.mock.timers.reset(); }
      deepEqual(editor.selected, ['last']);
      deepEqual(caret(), ['last', 'lastZ', 5, 5]);
    });
  }

  for (const ids of [['a'], ['a', 'b']]) test(`${contract}: a letter after removal is named (${ids})`, async t => {
    const { open, ask, answer, key, box, canvas, editor } = await page(t, contract);
    await open('a');
    equal(box().localName, 'textarea');
    editor.select(ids);
    ask([remove('a')], '', true, true);
    await answer();
    ok(box() === canvas);
    const before = editor.section;
    await key('Delete');
    deepEqual(editor.section, before);
    await key('ArrowDown');
    ok(box() === canvas);
    await key('X');
    match(editor.querySelector('[data-slot=agility-key-note]').textContent, /“X” was not written/);
  });

  test(`${contract}: the count does not keep saying one after the last choice goes`, async t => {
    const { editor, ask, answer, count } = await page(t, contract);
    editor.select(three);
    editor.select(['a']);
    equal(count(), '1 block selected');
    ask([remove('a')], '', true, true);
    await answer();
    equal(count(), 'No blocks selected');
  });

  test(`${contract}: an explicit target that was removed cannot be selected`, async t => {
    const { editor, ask, answer } = await page(t, contract);
    editor.select(['a']);
    ask([remove('a')], 'a', true, true);
    await answer();
    ok(!editor.section.blocks.some(b => b.id === 'a'));
    deepEqual(editor.selected, []);
  });

  test(`${contract}: an id put back in the same batch is still selected`, async t => {
    const { editor, ask, answer, choices } = await page(t, contract);
    editor.select(['a']);
    ask([remove('a'), { ...add, block: { ...blocks[1], text: 'Back' } }], '', true, true);
    await answer();
    equal(editor.section.blocks[1].text, 'Back');
    deepEqual(editor.selected, ['a']);
    deepEqual(choices, [['a']]);
  });

  test(`${contract}: Redo leaves only the surviving block selected`, async t => {
    const { editor, ask, answer } = await page(t, contract);
    editor.select(three);
    ask([remove('a'), remove('c')], '', true, true);
    await answer();
    ok(editor.undo());
    await quiet();
    deepEqual(editor.selected, three);
    ok(editor.redo());
    await quiet();
    deepEqual(editor.selected, ['b']);
  });
}
