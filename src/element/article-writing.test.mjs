import assert from 'node:assert/strict';
import test from 'node:test';
import { articleFlow, compactOrder } from '../canvas/article-order.js';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { box, dispatchFrom, editing, flush, key, mount, node, status } from './text-edit-harness.mjs';

const draft = el => el.querySelector('[data-slot="agility-text"]');

function caret(doc, area, text) {
  assert.ok(area);
  assert.equal(doc.activeElement, area);
  assert.equal(area.value, text);
  assert.deepEqual([area.selectionStart, area.selectionEnd], [0, 0]);
}

test('Enter in the middle of the title visits the first paragraph without changing it or making a step', () => {
  const page = startPage();
  const { el, area, doc, details } = editing('h1', page);
  assert.match(area.getAttribute('aria-description'), /^Enter saves and goes on below\. Esc saves\.$/);
  area.setSelectionRange(3, 3);
  assert.ok(key(area, 'Enter').defaultPrevented);
  caret(doc, box(el, 'p1'), page.blocks[1].text);
  assert.deepEqual(el.selected, ['p1']);
  assert.equal(box(el, 'h1'), undefined);
  assert.deepEqual(details('ops'), []);
  assert.equal(el.undo(), false);
});

test('Enter from the title selects template words so the first input replaces them', () => {
  const page = startPage();
  page.blocks[1].text = 'Write a paragraph.';
  const { el, area, doc } = editing('h1', page);
  key(area, 'Enter');
  const body = box(el, 'p1');
  assert.equal(doc.activeElement, body);
  assert.deepEqual([body.selectionStart, body.selectionEnd], [0, body.value.length]);
  body.value = body.value.slice(0, body.selectionStart) + 'My lead' + body.value.slice(body.selectionEnd);
  dispatchFrom(body, 'input');
  key(body, 'Escape');
  assert.equal(el.section.blocks[1].text, 'My lead');
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

test('Enter in the middle of the title skips paragraphs above it', () => {
  const page = startPage();
  page.blocks.unshift({ id: 'before', type: 'paragraph', text: 'Preface' });
  const { el, area, doc } = editing('h1', page);
  area.setSelectionRange(3, 3);
  key(area, 'Enter');
  caret(doc, box(el, 'p1'), page.blocks[2].text);
  assert.deepEqual(el.selected, ['p1']);
});

test('Cmd+Z in a body just entered takes back the last step on the page, and the caret stays in the body', () => {
  const page = startPage();
  const { el, doc } = mount({ frame: 'wide' }, page);
  assert.ok(el.apply({ op: 'patch-block', id: 'p1', set: { text: 'Earlier edit' } }));
  el.focusBlock('h1');
  key(doc.activeElement, 'Enter');
  /** @type {any} */ (doc.activeElement).setSelectionRange(3, 3);
  key(doc.activeElement, 'Enter');
  const body = box(el, 'p1');
  caret(doc, body, 'Earlier edit');
  assert.equal(key(body, 'z', { metaKey: true }).defaultPrevented, true);
  assert.deepEqual(el.section, page);
  assert.equal(doc.activeElement, box(el, 'p1'));
  assert.equal(box(el, 'p1').value, page.blocks[1].text);
});

test('Enter in the middle saves the title once and moves past intervening blocks to the first paragraph', () => {
  const page = startPage();
  [page.blocks[1], page.blocks[2]] = [page.blocks[2], page.blocks[1]];
  const { el, area, doc, details } = editing('h1', page);
  area.value = 'A fresh title';
  area.setSelectionRange(2, 2);
  key(area, 'Enter');
  assert.equal(el.section.blocks[0].heading, 'A fresh title');
  caret(doc, box(el, 'p1'), page.blocks[2].text);
  assert.equal(details('ops').length, 1);
  assert.ok(key(doc.activeElement, 'z', { metaKey: true }).defaultPrevented);
  assert.deepEqual(el.section, page);
  assert.equal(doc.activeElement, box(el, 'h1'), 'back in the title');
  assert.equal(el.undo(), false);
});

test('without a paragraph, the title opens a new draft, committed only once it has words', () => {
  const page = startPage();
  page.blocks.splice(1, 1);
  for (const frame of Object.values(page.layout.frames)) delete frame.places.p1;
  const { el, doc, area, details } = editing('h1', page);
  key(area, 'Enter');
  const next = draft(el);
  caret(doc, next, '');
  assert.match(next.getAttribute('aria-label'), /New paragraph/);
  assert.match(next.getAttribute('aria-description'), /Enter splits or adds a paragraph/);
  assert.deepEqual(el.section, page);
  assert.deepEqual(details('ops'), []);
  next.value = 'The first sentence.';
  key(next, 'Escape');
  const added = el.section.blocks[1];
  assert.equal(added.type, 'paragraph');
  assert.equal(added.text, next.value);
  assert.equal(doc.activeElement, node(el, added.id));
  assert.equal(details('ops').length, 1);
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

test('the title does not overwrite a bound paragraph', () => {
  const page = startPage();
  page.blocks[1].binding = { field: 'summary' };
  const { area, el, doc } = editing('h1', page);
  area.setSelectionRange(3, 3);
  key(area, 'Enter');
  assert.ok(!draft(el));
  assert.equal(doc.activeElement, node(el, 'p1'));
  assert.match(status(el).textContent, /summary/);
  assert.deepEqual(el.section, page);
});

for (const frame of ['wide', 'compact']) {
  test('Enter splits at the caret in ' + frame + ', with both placements and focus in one undo step', () => {
    const page = startPage();
    page.blocks[1].text = 'The first sentence. The second sentence.';
    const { el, doc, details } = mount({ frame }, page);
    el.focusBlock('p1');
    key(doc.activeElement, 'Enter');
    const area = box(el, 'p1'), at = area.value.indexOf(' The');
    area.setSelectionRange(at, at);
    assert.equal(key(area, 'Enter', { shiftKey: true }).defaultPrevented, false);
    assert.ok(key(area, 'Enter').defaultPrevented);
    const after = el.section, next = after.blocks[2];
    assert.equal(after.blocks[1].text, 'The first sentence.');
    assert.equal(next.type, 'paragraph');
    assert.equal(next.text, 'The second sentence.');
    assert.deepEqual(el.selected, [next.id]);
    caret(doc, box(el, next.id), next.text);
    assert.equal(status(el).textContent, 'Paragraph split.');
    assert.equal(details('ops').length, 1);
    const order = after.blocks.map(b => b.id);
    assert.deepEqual(order, ['h1', 'p1', next.id, 'img', 'a1']);
    assert.equal(compactOrder(after)?.follows, true);
    for (const name of ['wide', 'compact']) {
      assert.ok(articleFlow(after, name, next.id));
      const { places } = after.layout.frames[name];
      const drawn = Object.keys(places).sort((a, b) => places[a].area[0] - places[b].area[0]);
      assert.deepEqual(drawn, order);
      const [, left, end, right] = places.p1.area;
      assert.deepEqual(places[next.id].area, [end, left, end + 1, right]);
      assert.equal(places.img.area[0], end + 1);
      assert.deepEqual(places.img.focal, page.layout.frames[name].places.img.focal);
    }
    assert.ok(key(doc.activeElement, 'z', { ctrlKey: true }).defaultPrevented);
    assert.deepEqual(el.section, page);
    assert.equal(doc.activeElement, box(el, 'p1'));
    assert.equal(box(el, 'p1').selectionStart, 'The first sentence.'.length, 'where the two halves meet');
    assert.equal(el.undo(), false);
    assert.ok(el.redo());
    assert.deepEqual(el.section, after);
    assert.deepEqual(compactOrder(el.section)?.slots.map(([id]) => id), order);
  });
}

test('a pending paragraph can itself be split before it has ever been saved', () => {
  const page = startPage();
  page.layout.frames.compact = { cols: 8 };
  const { el, doc, area, details } = editing('p1', page);
  area.setSelectionRange(area.value.length, area.value.length);
  key(area, 'Enter');
  const fresh = draft(el);
  fresh.value = 'One\nlineTwo';
  fresh.setSelectionRange(8, 8);
  key(fresh, 'Enter');
  const after = el.section;
  assert.deepEqual(after.blocks.slice(2, 4).map(b => b.text), ['One\nline', 'Two']);
  assert.deepEqual(after.layout.frames.compact, { cols: 8 });
  const { places } = after.layout.frames.wide;
  assert.deepEqual(after.blocks.slice(2, 5).map(b => places[b.id].area[0]), [6, 7, 8]);
  assert.equal(details('ops').length, 1);
  const tail = box(el, after.blocks[3].id);
  caret(doc, tail, 'Two');
  tail.value = 'New words';
  dispatchFrom(tail, 'input');
  assert.equal(key(tail, 'z', { ctrlKey: true }).defaultPrevented, false, 'native typing undo');
  tail.value = 'Two';
  key(tail, 'Escape');
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

for (const id of ['h1', 'p1']) {
  test(id + ' keeps composition, held Enter and read-only out of structural edits', () => {
    const page = startPage();
    const { el, doc, area, details } = editing(id, page);
    area.value = 'Just typing';
    area.setSelectionRange(4, 4);
    for (const props of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }]) {
      assert.equal(key(area, 'Enter', props).defaultPrevented, false);
    }
    assert.ok(key(area, 'Enter', { repeat: true }).defaultPrevented);
    el.readOnly = true;
    assert.ok(key(area, 'Enter').defaultPrevented);
    assert.equal(doc.activeElement, area);
    assert.equal(area.value, 'Just typing');
    assert.match(status(el).textContent, /read-only/);
    assert.deepEqual(details('ops'), []);
    assert.deepEqual(el.section, page);
  });
}

test('Core refusal leaves both halves editable and retry splits only after acceptance', async () => {
  const page = startPage();
  const { el, doc, details } = mount({ contract: '0.2', frame: 'wide' }, page);
  el.accept = async () => { throw new Error('Rejected'); };
  el.focusBlock('p1');
  key(doc.activeElement, 'Enter');
  const area = box(el, 'p1');
  area.value = 'LeftRight';
  area.setSelectionRange(4, 4);
  key(area, 'Enter');
  assert.ok(!area.readOnly, 'it takes letters while the app thinks');
  await flush();
  assert.equal(doc.activeElement, area);
  assert.equal(area.value, 'LeftRight');
  assert.ok(!area.readOnly);
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, page);
  el.accept = async () => ({ rev: '2', field_revs: {} });
  key(area, 'Enter');
  assert.deepEqual(el.section, page);
  await flush();
  assert.deepEqual(el.section.blocks.slice(1, 3).map(b => b.text), ['Left', 'Right']);
  caret(doc, draft(el), 'Right');
  assert.equal(details('ops').length, 1);
});
