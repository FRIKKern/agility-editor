import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { fieldFlow } from '../src/chrome/field-flow.js';
import { createFindReplacePanel } from '../src/chrome/find-replace.js';
import { historyStore } from '../src/chrome/standalone-history-store.js';
import { applyReplaceOp, planReplaceAll } from '../src/core/doc-search.js';
import { article, quiet, view } from '../test-support/held-article.mjs';
import { ownPage } from '../test-support/own-page.mjs';

globalThis.DOMParser = view.DOMParser;
const hero = { id: 'b0', type: 'hero' };

for (const head of ['heading', 'title']) for (const intro of ['text', 'content']) {
  test(`Replace all counts one Hero line and Undo restores both ${head} and ${intro}`, async t => {
    const section = article(1);
    const before = { ...hero, [head]: 'Free entry', [intro]: 'Free entry' };
    section.blocks = [{ ...before }];
    const page = await ownPage(t, section);
    const { editor, document, s } = page;
    let applied;
    const { panel, sync } = createFindReplacePanel(document, {
      onOps: ops => { applied = editor.apply(ops, 'Replace all'); },
    });
    document.body.append(panel);
    sync({ section: editor.section, rev: editor.rev });
    for (const [name, value] of [['find', 'Free'], ['replace', 'Paid']]) {
      const input = panel.querySelector(`[name=${name}]`);
      input.value = value;
      input.dispatchEvent(new view.Event('input'));
    }
    equal(panel.querySelector('[aria-live]').textContent, '1 match.');
    panel.querySelector('ui-button').firstElementChild.click();
    equal(await applied, true);
    await s.settle();
    const shown = () => editor.querySelector('[data-block-id=b0]').textContent;
    equal(shown(), 'Paid entry');
    deepEqual(s.page.section.blocks[0], { ...hero, [head]: 'Paid entry', [intro]: 'Paid entry' });
    await page.pressBar('Undo');
    await s.settle();
    equal(shown(), 'Free entry');
    deepEqual(s.page.section.blocks[0], before);
  });
}

test('Replace all keeps a hidden copy in step and Undo restores its spacing', () => {
  const doc = { blocks: [{ ...hero, heading: 'Free entry', content: ' Free  entry ' }] };
  const op = { op: 'patch-block', id: 'b0', patch: { heading: 'Tickets' } };
  const { section, inverse } = applyReplaceOp(doc, planReplaceAll(doc, 'Free entry', 'Tickets').batch.ops[0]);
  equal(section.blocks[0].content, 'Tickets');
  deepEqual(applyReplaceOp(section, inverse).section, doc);
  deepEqual(planReplaceAll(doc, 'Free entry', 'Tickets').batch.ops, [
    { ...op, patch: { heading: 'Tickets', content: 'Tickets' } },
  ]);
});

test('a heading-only patch changes only the heading, just as it does on the host', async t => {
  const editor = view.document.body.appendChild(view.document.createElement('bp-agility'));
  t.after(() => editor.remove());
  const stored = article(1);
  stored.blocks = [{ ...hero, heading: 'Free', text: 'Free' }];
  editor.contract = '0.2';
  editor.section = structuredClone(stored);
  editor.accept = ([op]) => {
    Object.assign(stored.blocks[0], op.patch);
    return { rev: '1', field_revs: {} };
  };
  equal(await editor.apply({ op: 'patch-block', id: 'b0', patch: { heading: 'Paid' } }), true);
  await quiet();
  deepEqual(stored.blocks, [{ ...hero, heading: 'Paid', text: 'Free' }]);
  deepEqual(editor.section.blocks, stored.blocks);
  const shown = () => editor.querySelector('[data-block-id=b0]').textContent;
  equal(shown(), 'PaidFree');
  editor.section = structuredClone(stored);
  equal(shown(), 'PaidFree');
});

for (const [patch, words] of [
  [{ heading: 'Free' }, { heading: 'Monday', text: 'Monday' }],
  [{ title: 'Free' }, { title: 'Monday', content: 'Monday' }],
  [{ heading: 'Free', title: 'Free' }, { heading: 'Monday', title: 'Monday', text: 'Monday' }],
]) {
  test(`Undo and Redo a saved replacement of just ${Object.keys(patch).join(' and ')}`, async t => {
    const section = article(1), saved = { ...hero, ...words };
    section.blocks = [saved];
    const op = { op: 'patch-block', id: 'b0', patch };
    const step = { label: 'Replace all', actor: 'local', text: true, before: null, after: null, ops: [op] };
    historyStore(view).save({ section, rev: '1' }, { undo: [step], redo: [], fields: [] });
    t.mock.method(view.Storage.prototype, 'clear', () => {});
    const page = await ownPage(t, section);
    await page.pressBar('Undo');
    await page.s.settle();
    deepEqual(page.s.page.section.blocks, [{ ...saved, ...patch }]);
    await page.pressBar('Redo');
    await page.s.settle();
    deepEqual(page.s.page.section.blocks, [saved]);
  });
}

test('a different introduction has its own match even after undoing a change that joined the lines', () => {
  const doc = { blocks: [{ ...hero, heading: 'Free', text: 'Monday' }] };
  const { section, inverse } = applyReplaceOp(doc, planReplaceAll(doc, 'Free', 'Monday').batch.ops[0]);
  const back = applyReplaceOp(section, inverse).section;
  deepEqual(back, doc);
  deepEqual(planReplaceAll(back, 'Monday', 'Friday').batch.ops, [
    { op: 'patch-block', id: 'b0', patch: { text: 'Friday' } },
  ]);
});

test('a Hero with no binding mode shows the field but Stop filling keeps its own text', async t => {
  const section = article(1), local = { ...hero, title: 'Free entry', text: 'Local' };
  section.blocks = [{ ...local, binding: { field: 'day' } }];
  const fields = [{ name: 'day', title: 'Day', type: 'string' }];
  const { editor, s } = await ownPage(t, section, { fields, values: { day: 'Friday' } });
  equal(editor.querySelector('[data-block-id=b0]').textContent, 'Free entryFriday');
  await fieldFlow(editor, fields).stop('b0');
  await s.settle();
  deepEqual(s.page.section.blocks[0], local);
});
