import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { inspectSection } from '../chrome/mail-preview-view.js';
import { project } from '../chrome/tui-project.js';
import { renderPageShape } from '../canvas/page-render.js';
import { startPage } from '../../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<main tabindex="0"></main>');
const { document, HTMLElement, customElements, Event, CustomEvent, KeyboardEvent } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS: { escape: id => id } });
await import('./bp-agility.js');

const outside = document.querySelector('main');
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const key = (key, props = {}) =>
  !document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...props }));

function mount(t, page = startPage(), id = 'p1') {
  const el = document.createElement('bp-agility'), batches = [];
  el.addEventListener('bp-agility:ops', e => batches.push(e.detail.ops));
  document.body.append(el);
  t.after(() => el.remove());
  el.section = page;
  const block = id => el.querySelector('[data-block-id="' + id + '"]');
  const box = () => el.querySelector('[data-slot="agility-text"]');
  assert.ok(el.focusBlock(id));
  assert.ok(key('Enter'));
  const area = box();
  assert.equal(document.activeElement, area);
  return { el, area, box, block, batches };
}

function type(area, value) {
  area.value = value;
  area.dispatchEvent(new Event('input', { bubbles: true }));
}

function atEnd(area, text) {
  assert.equal(document.activeElement, area);
  assert.equal(area.value, text);
  assert.deepEqual([area.selectionStart, area.selectionEnd], [text.length, text.length]);
}

for (const from of ['h1', 'p1']) {
  test('Backspace cancels the unwritten draft below ' + from + ' without an edit', async t => {
    const page = startPage();
    if (from === 'h1') {
      page.blocks.splice(1, 1);
      for (const frame of Object.values(page.layout.frames)) delete frame.places.p1;
    }
    const { el, area, box, batches } = mount(t, page, from);
    const words = area.value;
    assert.ok(key('Enter'));
    const draft = box();
    atEnd(draft, '');
    assert.ok(key('Backspace'));
    await flush();
    assert.equal(draft.isConnected, false);
    atEnd(box(), words);
    assert.deepEqual(el.selected, [from]);
    assert.deepEqual(el.section, page);
    assert.deepEqual(batches, []);
    assert.equal(el.undo(), false);
  });
}

test('saving a blank draft returns to the preceding words and preserves their one Undo', t => {
  const { el, area, box, batches } = mount(t);
  const original = el.section;
  type(area, 'New sentence');
  key('Enter');
  const written = el.section;
  type(box(), '   ');
  assert.ok(key('Enter', { ctrlKey: true }));
  atEnd(box(), 'New sentence');
  assert.equal(batches.length, 1);
  assert.ok(key('z', { metaKey: true }));
  assert.deepEqual(el.section, original);
  assert.equal(el.undo(), false);
  assert.ok(el.redo());
  assert.deepEqual(el.section, written);
});

for (const action of ['Backspace', 'Enter', 'blur']) {
  test(action + ' removes the cleared tail of a split in one reversible step', async t => {
    const { el, area, box, block, batches } = mount(t);
    const original = el.section;
    const at = area.value.indexOf(' See');
    area.setSelectionRange(at, at);
    key('Enter');
    const split = el.section, tail = split.blocks[2];
    assert.equal(box().value, tail.text);
    // Pressed once it joins the tail to the words above (test/join-texts.test.mjs).
    assert.equal(key('Backspace', { repeat: true }), false, 'held, it does nothing at the start of real words');
    type(box(), action === 'Enter' ? ' \n ' : '');
    if (action === 'blur') outside.focus();
    else assert.ok(key(action));
    await flush();
    const after = el.section;
    assert.deepEqual(after.blocks.map(b => b.id), ['h1', 'p1', 'img', 'a1']);
    assert.deepEqual(after.layout, original.layout);
    assert.deepEqual(el.selected, ['p1']);
    assert.equal(batches.length, 2);
    assert.deepEqual(batches[1].map(op => [op.op, op.id]), [['remove-block', tail.id]]);
    if (action === 'blur') assert.equal(document.activeElement, outside);
    else atEnd(box(), split.blocks[1].text);
    assert.ok(el.undo());
    assert.deepEqual(el.section, split);
    assert.deepEqual(el.selected, [tail.id]);
    assert.equal(document.activeElement, action === 'blur' ? outside : box());
    if (action !== 'blur') assert.ok(block(tail.id).contains(box()), 'the caret is in the text that came back');
    assert.ok(el.undo());
    assert.deepEqual(el.section, original);
    assert.equal(el.undo(), false);
    assert.ok(el.redo());
    assert.deepEqual(el.section, split);
    assert.ok(el.redo());
    await flush();
    assert.deepEqual(el.section, after);
    assert.deepEqual(el.selected, ['p1']);
    assert.equal(document.activeElement, action === 'blur' ? outside : box());
    if (action !== 'blur') assert.ok(block('p1').contains(box()));
  });
}

test('Escape cancels clearing, and a later blur respects the newly focused block', async t => {
  const { el, area, box, block, batches } = mount(t);
  const original = el.section;
  type(area, '');
  assert.ok(key('Escape'));
  await flush();
  assert.deepEqual(el.section, original);
  assert.deepEqual(batches, []);
  assert.equal(document.activeElement, block('p1'));
  key('Enter');
  type(box(), '');
  el.focusBlock('img');
  await flush();
  assert.equal(block('p1'), null);
  assert.equal(document.activeElement, block('img'));
  assert.deepEqual(el.selected, ['img']);
  assert.ok(el.undo());
  assert.deepEqual(el.section, original);
});

test('a saved blank takes only plain Backspace at a collapsed start, then returns to the quote', async t => {
  const page = startPage();
  page.blocks[0] = { type: 'quote', id: 'h1', text: 'A quotation', attribution: 'Writer' };
  page.blocks[1].text = '  ';
  const { area, el, box, batches } = mount(t, page);
  for (const [from, to] of [[1, 1], [0, 2]]) {
    area.setSelectionRange(from, to);
    assert.equal(key('Backspace'), false);
  }
  area.setSelectionRange(0, 0);
  for (const prop of ['isComposing', 'repeat', 'metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
    assert.equal(key('Backspace', { [prop]: true }), false);
  }
  assert.deepEqual(batches, []);
  assert.ok(key('Backspace'));
  atEnd(box(), 'A quotation');
  assert.deepEqual(el.section.blocks[0], page.blocks[0]);
  assert.ok(key('z', { ctrlKey: true }));
  await flush();
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

test('when the first paragraph is empty, focus the next block without opening its caption', t => {
  const page = startPage();
  page.blocks.shift();
  for (const frame of Object.values(page.layout.frames)) delete frame.places.h1;
  page.blocks[0].text = '';
  const { el, block, box } = mount(t, page);
  assert.ok(key('Backspace'));
  assert.equal(document.activeElement, block('img'));
  assert.equal(box(), null);
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('the only block remains writable and can still save words', async t => {
  const page = startPage();
  page.blocks = [page.blocks[1]];
  for (const frame of Object.values(page.layout.frames)) frame.places = { p1: frame.places.p1 };
  page.blocks[0].text = '';
  const { el, area, box, batches } = mount(t, page);
  key('Backspace');
  key('Enter');
  assert.equal(document.activeElement, area);
  outside.focus();
  await flush();
  assert.equal(document.activeElement, outside);
  assert.deepEqual(el.section, page);
  assert.deepEqual(batches, []);
  el.focusBlock('p1');
  key('Enter');
  type(box(), 'Still writing');
  key('Escape');
  assert.equal(el.section.blocks[0].text, 'Still writing');
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('a key in legacy content deletes none of it, and an empty text box no replacement document', async t => {
  const page = startPage();
  delete page.blocks[1].text;
  page.blocks[1].content = 'Keep these words';
  const { el, area, batches } = mount(t, page);
  assert.equal(area.value, 'Keep these words');
  key('Backspace');
  key('Enter');
  outside.focus();
  await flush();
  assert.deepEqual(el.section, page);
  assert.deepEqual(batches, []);
  const next = mount(t);
  type(next.area, '');
  next.el.section = page;
  await flush();
  assert.deepEqual(next.el.section, page);
  assert.deepEqual(next.batches, []);
});

test('a refused removal retries without taking focus back after delayed acceptance', async t => {
  const page = startPage();
  for (const frame of Object.values(page.layout.frames)) delete frame.places.p1;
  const { el, area, block, batches } = mount(t, page);
  el.accept = async () => { throw new Error('Declined'); };
  type(area, '');
  assert.ok(key('Backspace'));
  await flush();
  assert.deepEqual(el.section, page);
  assert.deepEqual(batches, []);
  assert.equal(el.undo(), false);
  assert.equal(document.activeElement.value, '');
  el.accept = async () => ({ rev: '2' });
  assert.ok(key('Backspace'));
  outside.focus();
  await flush();
  assert.equal(document.activeElement, outside);
  assert.equal(block('p1'), null);
  assert.equal(batches.length, 1);
});

test('leaving a blank draft keeps outside focus and creates no history', async t => {
  const { area, el, box, batches } = mount(t);
  const original = el.section;
  key('Enter');
  assert.notEqual(box(), area);
  outside.focus();
  await flush();
  assert.equal(document.activeElement, outside);
  assert.equal(box(), null);
  assert.deepEqual(el.section, original);
  assert.deepEqual(batches, []);
  assert.equal(el.undo(), false);
});

test('a repaint or a read-only editor cannot turn a blank into a deletion', async t => {
  const { el, area, batches } = mount(t);
  const original = el.section;
  type(area, '');
  el.readOnly = true;
  key('Backspace');
  assert.equal(document.activeElement, area);
  assert.match(area.title, /read-only/);
  el.readOnly = false;
  el.frame = 'compact';
  await flush();
  assert.deepEqual(el.section, original);
  assert.deepEqual(batches, []);
});

test('live HTML, email and terminal omit saved whitespace while retaining adjacent blocks', () => {
  const section = startPage(), { blocks } = section;
  blocks[1].text = ' \n ';
  const live = renderPageShape({
    id: 'article', rev: '1', draft: false, updatedAt: null, sections: [section], fields: [],
    readingOrder: blocks.map(b => b.id),
  });
  assert.equal(live.status, 200);
  const expected = ['h1', 'img', 'a1'];
  assert.deepEqual([...live.html.matchAll(/data-block="([^"]+)"/g)].map(m => m[1]), expected);
  const mail = inspectSection(section, {}, blocks);
  assert.ok(mail.html);
  assert.deepEqual(mail.checkpoint.mail.chunks.flatMap(chunk => chunk.nodes.map(b => b.id)), expected);
  assert.deepEqual(project(section, {}, []).plan.readingOrder, expected);
});
