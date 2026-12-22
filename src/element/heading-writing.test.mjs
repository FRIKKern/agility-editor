// Enter after any heading goes on in a paragraph below, as after the article's title: every letter lands there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { box, dispatchFrom, editing, flush, key, mount, node, status } from './text-edit-harness.mjs';

const draft = (el) => el.querySelector('[data-slot="agility-text"]');
const note = (el) => el.querySelector('[data-slot="agility-key-note"]').textContent;
const PARAGRAPH = /^Esc or (⌘|Ctrl\+)Enter saves\. Enter splits or adds a paragraph\./;
const said = (section) => section.blocks.map((b) => b.heading ?? b.text ?? b.type);
const type = (area, text) => {
  area.value = text;
  area.setSelectionRange(text.length, text.length);
  dispatchFrom(area, 'input');
};
const at = (doc, area) => assert.ok(area && doc.activeElement === area, 'the caret is in the paragraph');

/** The start page with a heading `s` of `level` at block `index`, or last. */
function withHeading(level, index) {
  const page = startPage(), { wide, compact } = page.layout.frames;
  page.blocks.splice(index, 0, { id: 's', type: 'heading', level, heading: 'Hours' });
  for (const [frame, left, right] of /** @type {const} */ ([[wide, 5, 21], [compact, 1, 9]])) {
    const above = page.blocks[index - 1].id, row = frame.places[above].area[2];
    for (const place of Object.values(frame.places)) {
      const [top, x, end, y] = place.area;
      if (top >= row) place.area = [top + 1, x, end + 1, y];
    }
    frame.places.s = { area: [row, left, row + 1, right] };
  }
  return page;
}
/** Three columns, a heading over a text in each. */
function columns() {
  const page = startPage(), { wide, compact } = page.layout.frames;
  page.blocks = [];
  wide.places = {};
  compact.places = {};
  for (const [i, x] of [1, 9, 17].entries()) for (const [j, kind] of ['heading', 'paragraph'].entries()) {
    const id = kind[0] + i, words = kind === 'heading' ? { level: 3, heading: `Head ${i}` } : { text: `Body ${i}` };
    page.blocks.push({ id, type: kind, ...words });
    wide.places[id] = { area: [1 + j, x, 2 + j, x + 8] };
    compact.places[id] = { area: [1 + i * 2 + j, 1, 2 + i * 2 + j, 9] };
  }
  return page;
}

for (const level of [1, 2, 3]) for (const index of [2, 4]) {
  test(`level ${level}, ${index === 2 ? 'high' : 'low'} on the page: two sentences go in, one Undo each`, () => {
    const page = withHeading(level, index), { el, area, doc, details } = editing('s', page), before = said(page);
    assert.match(area.getAttribute('aria-description'), /^Enter saves and goes on below\. Esc saves\.$/);
    type(area, 'Opening hours');
    key(area, 'Enter');
    at(doc, draft(el));
    assert.match(draft(el).getAttribute('aria-description'), PARAGRAPH, 'the new box says how a paragraph ends');
    assert.match(note(el), PARAGRAPH);
    type(draft(el), 'Nine to five.');
    key(draft(el), 'Enter');
    assert.match(note(el), PARAGRAPH);
    at(doc, draft(el));
    type(draft(el), 'Closed on Mondays.');
    key(draft(el), 'Escape');
    const after = [...before.slice(0, index), 'Opening hours', 'Nine to five.', 'Closed on Mondays.',
      ...before.slice(index + 1)];
    assert.deepEqual(said(el.section), after);
    assert.equal(details('ops').length, 3);
    for (const gone of ['Closed on Mondays.', 'Nine to five.']) {
      after.splice(after.indexOf(gone), 1);
      assert.ok(el.undo());
      assert.deepEqual(said(el.section), after);
    }
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.equal(el.undo(), false);
  });
}

test('an empty paragraph below is used, and one that still has sample words is ready to be replaced', () => {
  for (const text of ['', 'Write a paragraph.']) {
    const page = withHeading(2, 1);
    page.blocks[2].text = text;
    const { el, area, doc } = editing('s', page);
    key(area, 'Enter');
    const body = box(el, 'p1');
    at(doc, body);
    assert.match(note(el), PARAGRAPH);
    assert.deepEqual([body.selectionStart, body.selectionEnd], [0, text.length]);
    type(body, 'Nine to five.');
    key(body, 'Escape');
    assert.deepEqual(said(el.section), said(page).with(2, 'Nine to five.'));
  }
});

test('a paragraph opened and left without words is not kept, and Backspace goes back to the heading', async () => {
  const page = withHeading(2, 2);
  for (const leave of [(area) => key(area, 'Escape'), (area) => area.blur()]) {
    const { el, area, details } = editing('s', page);
    key(area, 'Enter');
    leave(draft(el));
    await flush();
    assert.ok(!draft(el));
    assert.deepEqual(el.section, page);
    assert.deepEqual(details('ops'), []);
  }
  const { el, area, doc } = editing('s', page);
  key(area, 'Enter');
  key(draft(el), 'Backspace');
  at(doc, box(el, 's'));
});

test('Escape and Cmd+Enter only save', () => {
  for (const [name, props] of /** @type {const} */ ([['Escape', {}], ['Enter', { metaKey: true }]])) {
    const { el, area, doc } = editing('s', withHeading(2, 2));
    type(area, 'Kept');
    key(area, name, props);
    assert.ok(!draft(el));
    assert.equal(doc.activeElement.dataset.blockId, 's');
    assert.equal(el.section.blocks[2].heading, 'Kept');
  }
});

test('a heading in a column of its own goes on in that column', () => {
  const page = columns(), { el, area, doc } = editing('h1', page);
  key(area, 'Enter');
  at(doc, draft(el));
  type(draft(el), 'Under the middle one.');
  key(draft(el), 'Escape');
  assert.deepEqual(said(el.section), said(page).toSpliced(3, 0, 'Under the middle one.'));
  const { places } = el.section.layout.frames.wide, added = el.section.blocks[3].id;
  assert.deepEqual([places[added].area[1], places[added].area[3]], [9, 17]);
  assert.ok(places[added].area[0] >= places.h1.area[2] && places.p1.area[0] >= places[added].area[2]);
});

test('where another box crosses its column, and on a free grid, Enter saves and says where letters go', async () => {
  const crossed = columns(), free = withHeading(2, 2);
  crossed.layout.frames.wide.places.h0.area = [1, 1, 2, 12];
  crossed.layout.frames.wide.places.h1.area = [1, 9, 2, 17];
  free.layout.article = false;
  for (const [id, page] of /** @type {const} */ ([['h1', crossed], ['s', free]])) {
    const { el, area, doc } = editing(id, page);
    type(area, 'Saved');
    key(area, 'Enter');
    await flush();
    assert.ok(!draft(el));
    assert.equal(doc.activeElement.dataset.blockId, id);
    assert.equal(el.section.blocks.find((b) => b.id === id).heading, 'Saved');
    assert.match(note(el), /Letters typed now go nowhere\. Press Enter to write in it again\./);
    key(doc.activeElement, 'Enter');
    assert.doesNotMatch(note(el), /go nowhere/);
  }
});

test('a slow save opens the paragraph once accepted; a refused one keeps the words in the heading', async () => {
  for (const refuse of [false, true]) {
    const page = withHeading(2, 2), { el, doc } = mount({ contract: '0.2', frame: 'wide' }, page);
    /** @type {{ resolve: (value: unknown) => void, reject: (why: unknown) => void }} */ const answer =
      /** @type {any} */ ({});
    el.accept = () => new Promise((resolve, reject) => { Object.assign(answer, { resolve, reject }); });
    el.focusBlock('s');
    key(doc.activeElement, 'Enter');
    const area = box(el, 's');
    type(area, 'Opening hours');
    key(area, 'Enter');
    await flush();
    assert.equal(box(el, 's').value, 'Opening hours', 'the words stay in sight while it is saved');
    if (refuse) answer.reject({ code: 'stale', message: 'No.' });
    else answer.resolve({ rev: '2', field_revs: {} });
    await flush();
    await flush();
    if (refuse) {
      assert.equal(box(el, 's').value, 'Opening hours');
      assert.equal(box(el, 's').readOnly, false);
      assert.match(status(el).textContent, /not saved/);
      assert.deepEqual(el.section, page);
    } else {
      at(doc, draft(el));
      assert.match(draft(el).getAttribute('aria-label'), /New paragraph/);
      assert.equal(el.section.blocks[2].heading, 'Opening hours');
    }
    assert.ok(node(el, 's'));
  }
});
