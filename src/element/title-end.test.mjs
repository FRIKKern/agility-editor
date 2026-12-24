// Enter at the end of the page's title opens an empty text right under it, never the words that stand there already.
// The text enters the page once it has words, as below any other heading.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { box, dispatchFrom, editing, flush, key, mount, status } from './text-edit-harness.mjs';

const draft = el => el.querySelector('[data-slot="agility-text"]');

test('Enter at the end of the title goes on in an empty text right under it, and one Undo takes it away', () => {
  for (const change of [false, true]) {
    const page = startPage(), { el, area, doc, details } = editing('h1', page);
    if (change) area.value = 'A morning on the lake';
    area.setSelectionRange(area.value.length, area.value.length);
    key(area, 'Enter');
    const next = draft(el);
    assert.ok(doc.activeElement === next);
    assert.equal(next.value, '');
    assert.match(next.getAttribute('aria-label'), /New paragraph/);
    next.value = 'We row out.';
    dispatchFrom(next, 'input');
    key(next, 'Escape');
    const { blocks, layout: { frames } } = el.section;
    assert.deepEqual(blocks.map(b => b.text ?? b.id), ['h1', 'We row out.', page.blocks[1].text, 'img', 'a1']);
    for (const { places } of [frames.wide, frames.compact]) {
      assert.equal(places[blocks[1].id].area[0], places.h1.area[2], 'right under the title');
      assert.ok(places.p1.area[0] >= places[blocks[1].id].area[2]);
    }
    assert.equal(details('ops').length, change ? 2 : 1);
    assert.ok(el.undo());
    assert.deepEqual(el.section.blocks.slice(1), page.blocks.slice(1), 'the text below never changed');
    if (change) assert.ok(el.undo());
    assert.deepEqual(el.section, page);
  }
});

test('a text opened under the title and left without words is not kept', async () => {
  for (const leave of [area => key(area, 'Escape'), area => key(area, 'Backspace'), area => area.blur()]) {
    const page = startPage(), { el, area, details } = editing('h1', page);
    key(area, 'Enter');
    leave(draft(el));
    await flush();
    assert.deepEqual(el.section, page);
    assert.deepEqual(details('ops'), []);
  }
});

test('an app that refuses the new text under the title: the words stay in it, and the bar says why', async () => {
  const page = startPage(), { el, doc } = mount({ contract: '0.2', frame: 'wide' }, page);
  el.accept = async () => { throw new Error('Rejected'); };
  el.focusBlock('h1');
  key(doc.activeElement, 'Enter');
  key(box(el, 'h1'), 'Enter');
  const next = draft(el);
  next.value = 'We row out.';
  next.setSelectionRange(11, 11);
  dispatchFrom(next, 'input');
  key(next, 'Enter');
  await flush();
  assert.equal(doc.activeElement, draft(el));
  assert.equal(draft(el).value, 'We row out.');
  assert.match(status(el).textContent, /New paragraph not saved/);
  assert.deepEqual(el.section, page);
});
