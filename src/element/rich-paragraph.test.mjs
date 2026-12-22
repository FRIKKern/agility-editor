// Italic and links typed in the paragraph itself, against the real shared editor on a page without layout. What a
// browser adds (real keys, input methods, places on the screen) is in scripts/dev-rich-writing.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../../test-support/paper-editor.mjs';
import { portableParagraph } from '../model/paragraph-runs.js';

const page = await paperPage(), { document, answer } = page;
const { surface, settle, key, select, paste, type } = writer(page);
const HREF = 'https://example.org/guide';
const GUIDE = [{ text: 'Read ' }, { text: 'the guide', italic: true, href: HREF }, { text: ' first.' }];
const said = () => document.querySelector('[data-slot="agility-key-note"]')?.textContent;

function mount(t, words, attrs = {}) {
  const el = /** @type {any} */ (document.createElement('bp-agility')), batches = [], page = startPage();
  const p1 = page.blocks.find((block) => block.id === 'p1');
  delete p1.text;
  Object.assign(p1, typeof words === 'string' ? { text: words } : words);
  el.addEventListener('bp-agility:ops', (ev) => batches.push(ev.detail.ops));
  Object.assign(el, attrs);
  document.querySelector('main').append(el);
  t.after(() => el.remove());
  el.section = page;
  const start = structuredClone(el.section);
  assert.ok(el.focusBlock('p1'));
  const node = (id = 'p1') => el.querySelector(`[data-block-id="${id}"]`);
  const block = (id = 'p1') => el.section.blocks.find((b) => b.id === id);
  const box = () => el.querySelector('[data-slot="agility-text"]');
  const written = () => el.section.blocks.filter((b) => b.type === 'paragraph')
    .map(({ text, content }) => text ?? content);
  return { el, start, batches, node, block, box, written };
}

const formatted = (...runs) => ({ content: portableParagraph(runs) });

test('until the editor is there, plain words open in the plain box and formatted ones say to wait', async (t) => {
  const plain = mount(t, 'One two');
  await key('Enter');
  assert.equal(plain.box().localName, 'textarea');
  await key('Escape');
  plain.el.remove();
  const rich = mount(t, formatted(...GUIDE));
  await key('Enter');
  assert.equal(rich.box(), null);
  assert.match(said(), /still loading/);
  assert.match(rich.node().textContent, /Read the guide first\./);
  assert.deepEqual(rich.el.section, rich.start);
});

test('the editor arrives', async () => { await answer(); });

test('opening and leaving without a change writes nothing, plain or formatted', async (t) => {
  const older = { content: { blocks: [{ type: 'text', text: 'Older form' }] } };
  for (const words of ['One two', formatted(...GUIDE), older]) {
    const { el, start, batches, box, node } = mount(t, words), html = node().firstElementChild.cloneNode(true);
    await key('Enter');
    assert.equal(box().localName, 'bp-paper-canvas');
    await key('Escape');
    assert.equal(box(), null);
    assert.deepEqual([el.section, batches, el.undo()], [start, [], false]);
    assert.ok(node().firstElementChild.isEqualNode(html), 'the page shows the words as before');
    el.remove();
  }
});

test('plain words stay the same plain string, and one Undo takes the edit back', async (t) => {
  const { el, start, batches, block } = mount(t, 'One two');
  await key('Enter');
  await type(' three');
  await key('Escape');
  assert.deepEqual(block(), { ...start.blocks[1], text: 'One two three' });
  assert.deepEqual(batches.map((ops) => ops.map(({ op, set }) => [op, set])),
    [[['patch-block', { text: 'One two three' }]]]);
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
  assert.equal(el.undo(), false);
  assert.ok(el.redo());
  assert.equal(block().text, 'One two three');
});

test('Ctrl+I on selected words is saved in Agility\'s own form, and undone and redone exactly', async (t) => {
  const { el, start, batches, block } = mount(t, 'One two three');
  await key('Enter');
  await select(4, 7);
  await key('i', { ctrlKey: true });
  assert.deepEqual(el.section, start, 'nothing is written while the box is open');
  await key('Escape');
  const content = portableParagraph([{ text: 'One ' }, { text: 'two', italic: true }, { text: ' three' }]);
  assert.deepEqual(block(), { id: 'p1', type: 'paragraph', content });
  assert.equal(batches.length, 1);
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
  assert.equal(el.undo(), false);
  assert.ok(el.redo());
  assert.deepEqual(block().content, content);
});

test('italic taken off again leaves the plain string', async (t) => {
  const { el, start, block } = mount(t, formatted({ text: 'All of it', italic: true }));
  await key('Enter');
  await select(0, 9);
  await key('i', { ctrlKey: true });
  await key('Escape');
  assert.deepEqual(block(), { id: 'p1', type: 'paragraph', text: 'All of it' });
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
});

test('every change in the open box is told to the page as input, as typing in a text box is', async (t) => {
  const { el } = mount(t, 'One two');
  let heard = 0;
  el.addEventListener('input', (ev) => { if (ev.target.closest('[data-slot="agility-text"]')) heard++; }, true);
  await key('Enter');
  await select(0, 3);
  assert.equal(heard, 0, 'opening and selecting change nothing');
  await key('i', { ctrlKey: true });
  assert.equal(heard, 1);
  await key('z', { ctrlKey: true });
  assert.equal(heard, 2);
});

test('Enter splits formatted words in one step, both halves keep it, and typing goes on in the second', async (t) => {
  const { el, start, batches, box, written, node } = mount(t, formatted(...GUIDE));
  await key('Enter');
  await select(8);
  await key('Enter');
  const link = { italic: true, href: HREF };
  const first = portableParagraph([{ text: 'Read ' }, { text: 'the', ...link }]);
  assert.deepEqual(written(), [first, portableParagraph([{ text: 'guide', ...link }, { text: ' first.' }])]);
  assert.equal(batches.length, 1);
  const second = el.section.blocks[el.section.blocks.findIndex((b) => b.id === 'p1') + 1].id;
  assert.ok(node(second).contains(box()));
  assert.equal(document.activeElement, surface());
  await select(5);
  await type('s');
  await key('Escape');
  // A letter typed at a link's end is not part of the link. The italic goes on.
  assert.deepEqual(written()[1], portableParagraph([{ text: 'guide', ...link }, { text: 's', italic: true },
    { text: ' first.' }]));
  assert.ok(el.undo());
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
  assert.equal(el.undo(), false);
});

test('Undo straight after a split puts the paragraph back whole', async (t) => {
  const { el, start } = mount(t, formatted(...GUIDE));
  await key('Enter');
  await select(8);
  await key('Enter');
  assert.ok((await key('z', { ctrlKey: true })).defaultPrevented);
  assert.deepEqual(el.section, start);
});

test('Enter at the end goes on in a new paragraph, which is written only once it has words', async (t) => {
  const { el, start, batches, written } = mount(t, formatted(...GUIDE));
  await key('Enter');
  await key('Enter');
  assert.deepEqual([el.section, batches], [start, []]);
  await type('More words');
  await key('Escape');
  assert.deepEqual(written(), [start.blocks[1].content, 'More words']);
  assert.equal(batches.length, 1);
});

test('Enter with nothing before the caret changes nothing', async (t) => {
  const { el, start, box } = mount(t, formatted(...GUIDE));
  await key('Enter');
  await select(0);
  assert.ok((await key('Enter')).defaultPrevented);
  assert.ok(box());
  assert.deepEqual(el.section, start);
  assert.equal(surface().children.length, 1);
});

test('formatting Agility cannot hold is never opened, changed or flattened', async (t) => {
  for (const mark of [{ type: 'strong' }, { type: 'strike' }, { type: 'link', href: 'javascript:alert(1)' }]) {
    const content = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Kept', marks: [mark] }] }] };
    const { el, start, batches, box } = mount(t, { content });
    await key('Enter');
    assert.equal(box(), null);
    assert.match(said(), /cannot be edited here\. Nothing was changed/);
    assert.deepEqual([el.section, batches], [start, []]);
    el.remove();
  }
});

test('only words, italic and safe links are written back, whatever the editor held', async (t) => {
  const { block, batches } = mount(t, formatted(...GUIDE));
  await key('Enter');
  await paste('<b>Bold</b> <i>soft</i> <u>under</u> <a href="javascript:alert(1)">trap</a> '
    + '<a href="https://example.org/a">safe</a>', 'x');
  await key('Escape');
  const runs = block().content.blocks[0].content;
  assert.equal(runs.map((run) => run.text).join(''), 'Read the guide first.Bold soft under trap safe');
  for (const run of runs) {
    assert.deepEqual(Object.keys(run), ['type', 'text', 'marks']);
    for (const mark of run.marks) assert.deepEqual(mark, mark.type === 'italic' ? { type: 'italic' }
      : { type: 'link', href: mark.href });
  }
  assert.deepEqual(runs.flatMap((run) => run.marks).filter((m) => m.href).map((m) => m.href),
    [HREF, 'https://example.org/a']);
  assert.deepEqual(Object.keys(block()).sort(), ['content', 'id', 'type']);
  assert.deepEqual(Object.keys(block().content), ['blocks']);
  assert.doesNotMatch(JSON.stringify(batches), /bpId|words-0|"value"|"children"/, 'the editor\'s own form stays out');
});

test('several pasted paragraphs are one step, and the editor\'s ids never reach the page', async (t) => {
  const { el, start, batches, written } = mount(t, 'One');
  await key('Enter');
  await paste('<p>a</p><p><i>b</i></p><p>c</p>', 'a\n\nb\n\nc');
  const canvas = surface().closest('bp-paper-canvas'), held = () => canvas.recoverySnapshot().blocks.map((b) => b.id);
  const first = held();
  canvas.undo();
  canvas.redo();
  const ids = new Set([...first, ...held()]);
  await key('Escape');
  assert.deepEqual(written(), ['Onea', portableParagraph([{ text: 'b', italic: true }]), 'c']);
  assert.equal(batches.length, 1);
  for (const { id } of el.section.blocks) assert.ok(!ids.has(id), `${id} is the page's own`);
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
});

test('a repaint or focus leaving saves the open words first', async (t) => {
  const { el, block } = mount(t, 'One');
  await key('Enter');
  await type(' two');
  surface().blur();
  await settle();
  assert.equal(block().text, 'One two');
  el.focusBlock('p1');
  await key('Enter');
  await type(' three');
  el.frame = 'compact';
  await settle();
  assert.equal(block().text, 'One two three');
});

test('Backspace takes an emptied formatted paragraph away, and Undo brings it back', async (t) => {
  const { el, start, block } = mount(t, formatted(...GUIDE));
  await key('Enter');
  await select(0, 99);
  await key('Backspace');
  assert.equal(surface().textContent.trim(), '');
  assert.ok(block());
  await key('Backspace');
  assert.equal(block(), undefined);
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
});

test('a host that takes ops keeps the plain box, as it cannot take formatting yet', async (t) => {
  const { box } = mount(t, 'One', { accept: () => ({ ok: true, rev: '2' }) });
  await key('Enter');
  assert.equal(box().localName, 'textarea');
});
