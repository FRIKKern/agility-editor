// The first words an author writes on the page in a text that has none, in an app that is asked about each step under
// contract 0.2. The app merges the patch into the block, as Core does (words-back.test.mjs has every text).
import assert from 'node:assert/strict';
import test from 'node:test';
import { asks, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, SRC = 'https://a.example/a.png';

/** @param {import('node:test').TestContext} t @param {Record<string, unknown>} block */
async function story(t, block) {
  const me = await asks(t), { editor } = me;
  let page = structuredClone(editor.section), rev = 1;
  page.blocks[1] = { id: 'p1', ...block };
  editor.contract = '0.2';
  editor.accept = async (/** @type {any[]} */ ops) => {
    for (const { op, id, patch } of JSON.parse(JSON.stringify(ops))) {
      assert.equal(op, 'patch-block');
      page = { ...page, blocks: page.blocks.map((/** @type {any} */ each) => each.id === id
        ? { ...each, ...patch } : each) };
    }
    return { rev: String(++rev), field_revs: {} };
  };
  editor.section = structuredClone(page);
  await quiet();
  return { ...me, stored: () => page.blocks[1],
    text: () => editor.querySelector('[data-slot=agility-text]'),
    /** What is read out at once, and what can be seen in the bar. */
    told: () => ['agility-status', 'agility-not-saved'].map((slot) =>
      editor.querySelector(`[data-slot=${slot}]`)?.textContent ?? ''),
    drawn: () => editor.querySelector('[data-block-id=p1]').textContent,
    said: () => [...doc.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ') };
}

for (const [what, key, block, before] of /** @type {[string, string, Record<string, unknown>, string][]} */ ([
  ['a picture without a caption', 'caption', { type: 'figure', src: SRC, alt: 'A pier' }, ''],
  ['a picture without a description either', 'caption', { type: 'image', src: SRC }, ''],
  ['a heading that has its words as its name', 'heading', { type: 'heading', level: 2, name: 'Older' }, 'Older'],
  ['a paragraph that has its words as its name', 'text', { type: 'paragraph', name: 'Older' }, 'Older'],
])) {
  test(`${what}: the first words are stored when the author finishes, and Undo and Redo go with them`, async (t) => {
    const me = await story(t, block), all = `${before}At dawn`;
    await me.open('p1');
    assert.ok(me.text(), 'its text opens');
    assert.equal(me.text().value, before, 'on the words that are seen');
    await me.type('At dawn');
    await me.key('Escape');
    await quiet();
    assert.doesNotMatch(me.said(), /not saved/);
    assert.ok(!me.text(), 'the text is closed');
    assert.equal(me.stored()[key], all);
    assert.match(me.drawn(), /At dawn/);
    assert.ok(me.undo());
    await quiet();
    assert.equal(me.stored()[key], before);
    assert.doesNotMatch(me.drawn(), /At dawn/);
    assert.ok(me.drawn().includes(before));
    assert.ok(me.redo());
    await quiet();
    assert.equal(me.stored()[key], all);
    assert.deepEqual(me.editor.section.blocks[1], me.stored());
  });
}

for (const [what, block, typed = 'At dawn'] of /** @type {[string, Record<string, unknown>, string?][]} */ ([
  // What is seen is in the box as it opens, also under an older key, and the author writes on.
  ['a picture that has a label', { type: 'figure', src: SRC, label: 'Older' }, 'OlderAt dawn'],
  ['a picture that has its caption inside', { type: 'figure', content: { src: SRC, caption: 'Older' } }],
  ['a heading that has a label', { type: 'heading', level: 2, label: 'Older' }, 'OlderAt dawn'],
  ['a heading that has a title', { type: 'heading', level: 2, title: 'Older' }, 'OlderAt dawn'],
  ['a heading that has a formatted label', { type: 'heading', level: 2,
    label: [{ type: 'text', text: 'Older', marks: ['strong'] }] }],
  ['a paragraph that has a title', { type: 'paragraph', title: 'Older' }, 'OlderAt dawn'],
  ['a button without words', { type: 'action', href: '/go' }],
  ['a button that has a title', { type: 'action', href: '/go', title: 'Older' }, 'OlderAt dawn'],
  ...['label', 'title', 'name'].map((older) => /** @type {[string, Record<string, unknown>, string]} */ (
    [`a quote that has a ${older}`, { type: 'quote', [older]: 'Older', attribution: 'Ann' }, 'OlderAt dawn'])),
])) {
  test(`${what}: the first words are refused, which is said, and they stay in the box`, async (t) => {
    const me = await story(t, block);
    await me.open('p1');
    await me.type('At dawn');
    await me.key('Escape');
    await quiet();
    assert.equal(me.text()?.value, typed);
    for (const said of me.told())
      assert.match(said, /not saved: it can’t be changed here\. The words stay in the box\. Copy your words\.$/);
    assert.deepEqual([me.stored(), me.editor.section.blocks[1]], [{ id: 'p1', ...block }, { id: 'p1', ...block }]);
    // What stood there closes it, and nothing is said of the words any more.
    me.text().value = typed.replace('At dawn', '');
    await me.key('Escape');
    assert.equal(me.text(), null);
    assert.deepEqual(me.told(), ['', '']);
    assert.deepEqual(me.stored(), { id: 'p1', ...block });
  });
}

test('an app that says no is asked again, also after a step that can’t be done here', async (t) => {
  const me = await story(t, { type: 'paragraph', text: 'Older' }), { editor } = me;
  assert.equal(editor.apply({ op: 'patch-block', id: 'p1', set: { label: 'New' } }), false);
  editor.accept = () => { throw new Error('No room'); };
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await quiet();
  const [alert, bar] = me.told();
  assert.match(alert, /not saved: the editor refused the edit\. The words stay in the box\. Press Esc to retry\.$/);
  assert.equal(bar, '“Older” not saved. The words stay in the box. Press Esc in the text to retry.');
  assert.equal(me.text().value, 'Older!');
});
