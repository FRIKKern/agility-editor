import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { box, createM1Page, dispatchFrom, editing, field, flush, key, mount, node } from './text-edit-harness.mjs';

/** @param {any} [text] */
function quotePage(text = 'Earlier') {
  const page = createM1Page();
  page.blocks[1] = { id: 'p1', type: 'quote', text, attribution: 'Writer' };
  return page;
}

function openQuote(page, method) {
  const session = mount({}, page);
  const { el, doc } = session;
  el.focusBlock('p1');
  const block = node(el, 'p1');
  let requests = 0;
  block.addEventListener('bp-agility:edit-block', () => { requests++; });
  if (method === 'double-click') dispatchFrom(block.firstElementChild.firstElementChild, 'dblclick');
  else key(doc.activeElement, method);
  return { ...session, requests, area: block.querySelector('[data-slot="agility-text"]') };
}

test('KEY-1 and UNDO-1: double-click, Enter and F2 edit the same quote in one step', () => {
  const results = [];
  for (const method of ['double-click', 'Enter', 'F2']) {
    const initial = quotePage();
    const { el, doc, area, requests, details } = openQuote(initial, method);
    assert.ok(area, method);
    assert.equal(requests, 0);
    assert.equal(doc.activeElement, area);
    assert.equal(area.value, 'Earlier');
    assert.equal(area.parentElement.localName, 'p');
    assert.equal(area.parentElement.parentElement.childNodes[1].localName, 'footer');
    assert.match(area.getAttribute('aria-label'), /Quote text/);
    area.value = 'One';
    dispatchFrom(area, 'input');
    area.value = 'One more';
    assert.ok(key(area, 'Escape').defaultPrevented);
    assert.equal(field(el, 'p1', 'text'), 'One more');
    assert.equal(field(el, 'p1', 'attribution'), 'Writer');
    assert.equal(doc.activeElement, node(el, 'p1'));
    assert.equal(details('ops').length, 1);
    results.push(el.section);
    assert.ok(el.undo());
    assert.deepEqual(el.section, initial);
    assert.equal(el.undo(), false);
    assert.ok(el.redo());
    assert.deepEqual(el.section, results.at(-1));
  }
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[0], results[2]);
});

test('a quote keeps legacy storage and selects starter words, while rich and bound bodies stay protected', () => {
  const page = quotePage();
  delete page.blocks[1].text;
  page.blocks[1].content = 'Add a quotation';
  const { area, el } = openQuote(page, 'Enter');
  assert.ok(area);
  assert.deepEqual([area.selectionStart, area.selectionEnd], [0, area.value.length]);
  area.value = 'Replacement';
  key(area, 'Escape');
  assert.equal(field(el, 'p1', 'content'), 'Replacement');
  assert.equal(field(el, 'p1', 'text'), undefined);
  const bound = quotePage();
  bound.blocks[1].binding = { field: 'title' };
  for (const protectedPage of [quotePage([{ text: 'Rich', marks: ['strong'] }]), bound]) {
    const session = openQuote(protectedPage, 'Enter');
    assert.equal(session.area, null);
    assert.deepEqual(session.details('ops'), []);
  }
});

function end(area, text) {
  area.value = text;
  area.setSelectionRange(text.length, text.length);
}

test('UNDO-1: Enter at the end adds a paragraph and focuses it in the same gesture as the words', () => {
  for (const mode of ['saved', 'derived', 'implied']) {
    const page = startPage();
    if (mode === 'derived') page.layout.frames.compact = { cols: 8 };
    if (mode === 'implied') delete page.layout.frames.compact;
    const { el, area, doc, details } = editing('p1', page);
    end(area, 'First');
    assert.ok(key(area, 'Enter').defaultPrevented);
    const { blocks, layout } = el.section;
    const next = blocks[2];
    assert.equal(blocks[1].text, 'First');
    assert.equal(next.type, 'paragraph');
    assert.equal(next.text, '');
    assert.equal(blocks[3].id, 'img');
    assert.deepEqual(el.selected, [next.id]);
    assert.equal(doc.activeElement, box(el, next.id));
    assert.equal(box(el, next.id).selectionStart, 0);
    assert.equal(details('ops').length, 1);
    for (const frame of Object.values(layout.frames)) {
      if (!frame.places) continue;
      const [, left, bottom, right] = frame.places.p1.area;
      assert.deepEqual(frame.places[next.id].area, [bottom, left, bottom + 1, right]);
      assert.ok(frame.places.img.area[0] > bottom);
    }
    if (mode !== 'saved') assert.deepEqual(layout.frames.compact, page.layout.frames.compact);
    key(doc.activeElement, 'Escape');
    const after = el.section;
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.equal(el.undo(), false);
    assert.ok(el.redo());
    assert.deepEqual(el.section, after);
  }
});

test('Shift+Enter inserts a native line break, preserved by Escape, repaint and undo', () => {
  for (const page of [createM1Page(), startPage()]) {
    const { area, el, details } = editing('p1', page);
    const before = el.section;
    end(area, 'First');
    assert.equal(key(area, 'Enter', { shiftKey: true }).defaultPrevented, false);
    end(area, 'First\nSecond');
    key(area, 'Escape');
    assert.equal(field(el, 'p1', 'text'), area.value);
    assert.match(node(el, 'p1').firstElementChild.getAttribute('style'), /white-space:\s*pre-line/);
    assert.equal(el.section.blocks.length, before.blocks.length);
    assert.equal(details('ops').length, 1);
    assert.ok(el.undo());
    assert.deepEqual(el.section, before);
  }
});

test('IME, a range and a mid-paragraph caret do not create a new block', () => {
  const { area, details } = editing('p1');
  end(area, 'Words');
  for (const props of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }]) {
    assert.equal(key(area, 'Enter', props).defaultPrevented, false);
  }
  for (const [from, to] of [[0, 5], [3, 3]]) {
    area.setSelectionRange(from, to);
    assert.equal(key(area, 'Enter').defaultPrevented, false);
  }
  assert.deepEqual(details('ops'), []);
});

test('a declined paragraph insertion keeps the draft available for retry and adds no undo step', async () => {
  const { el, area, doc } = editing('p1');
  const before = el.section;
  el.accept = () => Promise.reject(new Error('Try again'));
  end(area, 'Keep this draft');
  key(area, 'Enter');
  await flush();
  assert.deepEqual(el.section, before);
  assert.equal(doc.activeElement, box(el, 'p1'));
  assert.equal(box(el, 'p1').value, 'Keep this draft');
  assert.equal(box(el, 'p1').readOnly, false);
  assert.equal(el.undo(), false);
});

test('Core 0.2 waits for acceptance before showing a new paragraph and keeps one undo step', async () => {
  const page = startPage();
  const { el, doc, details } = mount({ contract: '0.2', frame: 'wide' }, page);
  /** @type {{ accept?: (answer: object) => void }} */
  const pending = {};
  el.accept = () => new Promise(done => { pending.accept = done; });
  el.focusBlock('p1');
  key(doc.activeElement, 'Enter');
  const area = box(el, 'p1');
  end(area, 'A first line');
  key(area, 'Enter');
  assert.equal(area.readOnly, true);
  assert.deepEqual(el.section, page);
  assert.deepEqual(details('ops'), []);
  assert.ok(pending.accept);
  pending.accept({ rev: '2', field_revs: {} });
  await flush();
  const added = el.section.blocks[2];
  assert.equal(added.type, 'paragraph');
  assert.equal(doc.activeElement, box(el, added.id));
  assert.equal(el.section.blocks[1].text, 'A first line');
  assert.equal(details('ops').length, 1);
  key(doc.activeElement, 'Escape');
  el.accept = async () => ({ rev: '3', field_revs: {} });
  assert.ok(el.undo());
  await flush();
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});
