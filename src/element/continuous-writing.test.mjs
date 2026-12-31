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

const draft = el => el.querySelector('[data-slot="agility-text"]');

test('UNDO-1: each paragraph enters history with its words and placements, never as a blank', () => {
  for (const mode of ['saved', 'derived', 'implied']) {
    const page = startPage();
    if (mode === 'derived') page.layout.frames.compact = { cols: 8 };
    if (mode === 'implied') delete page.layout.frames.compact;
    const { el, area, doc, details } = editing('p1', page);
    end(area, 'First');
    assert.ok(key(area, 'Enter').defaultPrevented);
    const first = el.section;
    assert.equal(first.blocks[1].text, 'First');
    assert.equal(first.blocks[2].id, 'img');
    assert.deepEqual(first.layout, page.layout);
    const nextBox = draft(el);
    assert.equal(doc.activeElement, nextBox);
    assert.equal(nextBox.value, '');
    assert.equal(nextBox.selectionStart, 0);
    assert.equal(details('ops').length, 1);
    end(nextBox, 'Second');
    key(nextBox, 'Escape');
    const { blocks, layout } = el.section;
    const next = blocks[2];
    assert.equal(next.type, 'paragraph');
    assert.equal(next.text, 'Second');
    assert.equal(blocks[3].id, 'img');
    assert.deepEqual(el.selected, [next.id]);
    assert.equal(doc.activeElement, node(el, next.id));
    assert.equal(details('ops').length, 2);
    assert.equal(details('ops')[1].ops[0].block.text, 'Second');
    for (const frame of Object.values(layout.frames)) {
      if (!frame.places) continue;
      const [, left, bottom, right] = frame.places.p1.area;
      assert.deepEqual(frame.places[next.id].area, [bottom, left, bottom + 1, right]);
      assert.ok(frame.places.img.area[0] > bottom);
    }
    if (mode !== 'saved') assert.deepEqual(layout.frames.compact, page.layout.frames.compact);
    const after = el.section;
    assert.ok(el.undo());
    assert.deepEqual(el.section, first);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.equal(el.undo(), false);
    assert.ok(el.redo());
    assert.deepEqual(el.section, first);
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

test('IME, a range and a caret at the start do not create a new block', () => {
  const { area, details } = editing('p1');
  end(area, 'Words');
  for (const props of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }]) {
    assert.equal(key(area, 'Enter', props).defaultPrevented, false);
  }
  for (const [from, to] of [[0, 5], [0, 0]]) {
    area.setSelectionRange(from, to);
    assert.equal(key(area, 'Enter').defaultPrevented, false);
  }
  assert.deepEqual(details('ops'), []);
});

test('a declined first edit keeps the draft available for retry and adds no undo step', async () => {
  const { el, area, doc } = editing('p1');
  const before = el.section;
  el.accept = () => Promise.reject(new Error('Try again'));
  end(area, 'Keep this draft');
  key(area, 'Enter');
  await flush();
  assert.deepEqual(el.section, before);
  assert.equal(doc.activeElement, box(el, 'p1'));
  assert.equal(box(el, 'p1').value, 'Keep this draft');
  assert.ok(!box(el, 'p1').readOnly);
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
  assert.ok(!area.readOnly, 'it takes letters while the app thinks');
  assert.deepEqual(el.section, page);
  assert.deepEqual(details('ops'), []);
  assert.ok(pending.accept);
  pending.accept({ rev: '2', field_revs: {} });
  await flush();
  assert.equal(el.section.blocks[2].id, 'img');
  assert.equal(doc.activeElement, draft(el));
  assert.equal(draft(el).value, '');
  assert.equal(el.section.blocks[1].text, 'A first line');
  assert.equal(details('ops').length, 1);
  key(doc.activeElement, 'Escape');
  el.accept = async () => ({ rev: '3', field_revs: {} });
  assert.ok(el.undo());
  await flush();
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

for (const close of ['Escape', 'blur']) {
  test('an untouched paragraph leaves no op, placement or undo on ' + close, async () => {
    const page = startPage();
    const { area, el, doc, details } = editing('p1', page);
    end(area, area.value);
    const rev = el.rev;
    key(area, 'Enter');
    const next = draft(el);
    assert.ok(next && next !== area);
    assert.equal(doc.activeElement, next);
    assert.equal(next.value, '');
    assert.deepEqual(el.section, page);
    for (const repeat of [true, true, false, false]) {
      assert.ok(key(next, 'Enter', { repeat }).defaultPrevented);
      assert.equal(doc.activeElement, next);
    }
    if (close === 'Escape') key(next, 'Escape');
    else next.blur();
    await flush();
    assert.equal(draft(el), null);
    assert.deepEqual(el.section, page);
    assert.equal(el.rev, rev);
    assert.deepEqual(details('ops'), []);
    assert.equal(el.undo(), false);
  });
}

test('held Enter cannot commit words, and clearing a paragraph stays editable on Enter', () => {
  const { area, el, doc, details } = editing('p1');
  const page = el.section;
  end(area, 'Draft');
  assert.ok(key(area, 'Enter', { repeat: true }).defaultPrevented);
  assert.equal(doc.activeElement, area);
  for (const text of ['', '  \n']) {
    end(area, text);
    assert.ok(key(area, 'Enter').defaultPrevented);
    assert.equal(doc.activeElement, area);
    assert.equal(area.value, text);
    assert.equal(area.getAttribute('aria-invalid'), 'true');
  }
  assert.deepEqual(details('ops'), []);
  key(area, 'Escape');
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

test('Enter continues from a newly written paragraph and Escape discards only the empty tail', () => {
  const page = startPage();
  const { el, area, details } = editing('p1', page);
  end(area, area.value);
  key(area, 'Enter');
  for (const text of ['Second', 'Third']) {
    const next = draft(el);
    end(next, text);
    key(next, 'Enter');
    assert.equal(draft(el).value, '');
  }
  key(draft(el), 'Escape');
  assert.deepEqual(el.section.blocks.slice(2, 4).map(b => b.text), ['Second', 'Third']);
  assert.equal(el.section.blocks[4].id, 'img');
  assert.equal(details('ops').length, 2);
  assert.ok(el.undo());
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('Core receives only a nonempty insertion, and a refused insertion keeps the draft for retry', async () => {
  const page = startPage();
  const { el, doc, details } = mount({ contract: '0.2', frame: 'wide' }, page);
  const batches = [];
  el.accept = async ops => {
    batches.push(ops);
    if (batches.length === 1) throw new Error('Retry');
    return { rev: '2', field_revs: {} };
  };
  el.focusBlock('p1');
  key(doc.activeElement, 'Enter');
  const area = box(el, 'p1');
  end(area, area.value);
  key(area, 'Enter');
  assert.deepEqual(batches, []);
  end(draft(el), 'Save these words');
  key(draft(el), 'Escape');
  await flush();
  assert.deepEqual(el.section, page);
  assert.equal(draft(el).value, 'Save these words');
  assert.equal(doc.activeElement, draft(el));
  assert.equal(details('ops').length, 0);
  key(draft(el), 'Escape');
  await flush();
  assert.equal(el.section.blocks[2].text, 'Save these words');
  assert.equal(details('ops').length, 1);
  assert.deepEqual(batches.map(ops => ops[0].block.text), ['Save these words', 'Save these words']);
});
