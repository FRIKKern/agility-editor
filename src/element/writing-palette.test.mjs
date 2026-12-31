import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { pendingSave, writing } from '../../test-support/writing-palette.mjs';
import { flush, key, mount, status } from './text-edit-harness.mjs';

const draftBox = el => el.querySelector('[data-slot="agility-text"]');

test('+ Block adds the block at once while the open paragraph saves, and the next save takes it', async t => {
  const { el, doc, details, palette, finish, typed, initial, fetch } = await writing(t);
  palette.click();
  assert.doesNotMatch(palette.status.textContent, /Read-only/);
  palette.press('quote');
  assert.equal(el.section.blocks[2].type, 'quote', 'the save still runs');
  assert.equal(fetch.mock.callCount(), 2, 'the page was loaded, and the words are being sent');
  await finish();
  const quote = draftBox(el);
  assert.ok(quote);
  assert.equal(doc.activeElement, quote);
  assert.equal(quote.closest('[data-block-id]').dataset.blockId, el.section.blocks[2].id);
  assert.equal(quote.value, 'Add a quotation');
  assert.deepEqual([quote.selectionStart, quote.selectionEnd], [0, quote.value.length]);
  assert.equal(details('ops').length, 2);
  const writes = fetch.mock.calls.slice(1).map(call => JSON.parse(call.arguments[1].body));
  assert.deepEqual(writes.map(write => write.rev), ['1', '2']);
  assert.deepEqual(writes[1].section, el.section);
  assert.ok(el.undo());
  assert.deepEqual(el.section, typed);
  await setImmediate();
  assert.ok(el.undo());
  assert.deepEqual(el.section, initial.section);
});

test('ready-made columns open their first heading for typing, and Undo takes all of it back', async t => {
  const { el, doc, palette, finish, typed } = await writing(t, false, startPage());
  palette.click();
  palette.press('three-columns');
  await finish();
  const heading = draftBox(el);
  assert.ok(heading);
  assert.equal(doc.activeElement, heading);
  assert.equal(heading.closest('[data-block-id]').dataset.blockId, 'three-columns-first-heading-1');
  assert.deepEqual([heading.value, heading.selectionStart, heading.selectionEnd], ['Write a heading', 0, 15]);
  assert.equal(el.section.blocks.length, typed.blocks.length + 9);
  await setImmediate();
  assert.ok(el.undo());
  assert.deepEqual(el.section, typed);
});

for (const kind of ['heading', 'action']) {
  test('a ' + kind + ' added while the open paragraph saves fills the article column', async t => {
    const { el, palette, finish, typed, fetch } = await writing(t, false, startPage());
    palette.click();
    palette.press(kind);
    assert.equal(el.section.blocks[2].type, kind);
    await finish();
    const writes = fetch.mock.calls.slice(1).map(call => JSON.parse(call.arguments[1].body));
    assert.equal(writes.length, 2);
    const saved = writes[1].section;
    assert.deepEqual(saved, el.section);
    const block = saved.blocks[2];
    assert.equal(block.type, kind);
    assert.deepEqual(saved.layout.frames.wide.places[block.id].area, [6, 5, 7, 21]);
    assert.deepEqual(saved.layout.frames.compact.places[block.id].area, [6, 1, 7, 9]);
    assert.ok(el.undo());
    assert.deepEqual(el.section, typed);
  });
}

test('+ Block stays usable if a paragraph finishes saving while the filter is open', async t => {
  const { el, palette, finish } = await writing(t);
  palette.click();
  await finish();
  palette.press('paragraph');
  assert.equal(el.section.blocks[2].type, 'paragraph');
  assert.equal(palette.status.textContent, '');
});

test('a block added while a save runs stays when that save fails, and Retry has it', async t => {
  const { el, palette, finish, details, elements, fetch } = await writing(t);
  palette.click();
  palette.press('paragraph');
  const page = el.section;
  assert.equal(page.blocks[2].type, 'paragraph');
  await finish(false);
  assert.deepEqual(el.section, page);
  assert.equal(details('ops').length, 2);
  assert.ok(el.hasAttribute('draft-unsaved'));
  elements.get('retry-save').dispatchEvent(new Event('action'));
  await setImmediate();
  assert.deepEqual(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).section, page);
});

test('standalone Enter leaves a writable caret even before the first PUT completes', async t => {
  const { el, doc, typed, finish, details } = await writing(t, true);
  assert.equal(typed.blocks[2].id, 'img');
  const draft = draftBox(el);
  assert.ok(draft);
  assert.equal(doc.activeElement, draft);
  draft.value = 'The next thought';
  await finish();
  assert.equal(doc.activeElement, draft);
  key(draft, 'Escape');
  await setImmediate();
  assert.equal(details('ops').length, 2);
  assert.equal(el.section.blocks[2].text, 'The next thought');
  assert.ok(el.undo());
  assert.deepEqual(el.section, typed);
});

test('Escape saves words typed into the next paragraph while the first PUT is pending', async t => {
  const { el, doc, typed, finish, details } = await writing(t, true);
  const draft = draftBox(el);
  draft.value = 'Keep this too';
  key(draft, 'Escape');
  assert.equal(details('ops').length, 2, 'at once, and the next save takes it');
  await finish();
  assert.equal(el.section.blocks[2].text, 'Keep this too');
  assert.equal(doc.activeElement.getAttribute('data-block-id'), el.section.blocks[2].id);
  assert.equal(details('ops').length, 2);
  assert.ok(el.undo());
  assert.deepEqual(el.section, typed);
});

test('a block chosen while a save runs lands after the block chosen then', async t => {
  const { el, palette, finish, details } = await writing(t);
  palette.click();
  palette.press('paragraph');
  const page = el.section;
  el.select(['img']);
  await finish();
  assert.deepEqual(page.blocks.map(({ type }) => type), ['heading', 'paragraph', 'paragraph', 'figure', 'action']);
  assert.deepEqual(el.section, page);
  assert.equal(details('ops').length, 2);
  assert.equal(palette.status.textContent, '');
});

test('a failed first PUT keeps the second paragraph on the page without a second write', async t => {
  const { el, doc, finish, details, fetch } = await writing(t, true);
  const draft = draftBox(el);
  draft.value = 'Still here';
  key(draft, 'Escape');
  const page = el.section;
  await finish(false);
  assert.equal(doc.activeElement.getAttribute('data-block-id'), page.blocks[2].id);
  assert.equal(page.blocks[2].text, 'Still here');
  assert.deepEqual(el.section, page);
  assert.equal(details('ops').length, 2);
  assert.equal(fetch.mock.calls.length, 2, 'the page was loaded, and sent once');
  assert.ok(el.hasAttribute('draft-unsaved'));
});

test('+ Block after Enter saves only the edited words and the chosen block', async t => {
  const { el, doc, palette, finish, typed, details, fetch } = await writing(t, true, startPage());
  doc.activeElement.blur();
  await flush();
  palette.click();
  palette.press('quote');
  await finish();
  assert.deepEqual(el.section.blocks.map(b => b.type), ['heading', 'paragraph', 'quote', 'figure', 'action']);
  const writes = fetch.mock.calls.slice(1).map(call => JSON.parse(call.arguments[1].body));
  assert.equal(writes.length, 2);
  for (const { section } of writes) {
    assert.deepEqual(section.blocks.filter(b => b.type === 'paragraph').map(b => b.text), ['Edited before adding']);
  }
  assert.equal(details('ops').length, 2);
  assert.ok(el.undo());
  assert.deepEqual(el.section, typed);
});

test('the new quote accepts typing before its own PUT finishes and saves those words once', async t => {
  const { el, doc, details, palette, finish, typed, fetch } = await writing(t, false, startPage());
  await finish();
  const complete = pendingSave(fetch);
  palette.click();
  palette.press('quote');
  const added = el.section, draft = draftBox(el);
  assert.equal(el.readOnly, true);
  assert.ok(draft);
  assert.equal(doc.activeElement, draft);
  assert.match(draft.getAttribute('aria-description'), /Added Quote.*Esc saves/);
  draft.value = 'A quotation of my own';
  key(draft, 'Escape');
  assert.equal(details('ops').length, 3, 'at once');
  complete(Response.json({ section: added, rev: '3' }));
  await setImmediate();
  await setImmediate();
  assert.equal(details('ops').length, 3);
  assert.equal(el.section.blocks[2].text, draft.value);
  assert.equal(doc.activeElement.getAttribute('data-block-id'), added.blocks[2].id);
  assert.ok(el.undo());
  assert.deepEqual(el.section, added);
  await setImmediate();
  assert.ok(el.undo());
  assert.deepEqual(el.section, typed);
});

for (const leave of [false, true]) {
  test('delayed quote acceptance respects focus ' + (leave ? 'outside the editor' : 'on + Block'), async () => {
    const { el, doc, details } = mount({ contract: '0.2', frame: 'wide' }, startPage());
    el.accept = async () => ({ rev: '2', field_revs: {} });
    el.focusBlock('p1');
    const trigger = doc.createElement('ui-button'), choice = doc.createElement('ui-button');
    const outside = doc.createElement('div');
    outside.setAttribute('tabindex', '0');
    doc.body.append(trigger, choice, outside);
    choice.focus();
    assert.ok(el.apply({
      op: 'insert-after', afterId: 'p1', block: { type: 'quote', id: 'q', text: 'Add a quotation' },
    }, 'Insert Quote', 'q', trigger));
    trigger.focus();
    if (leave) outside.focus();
    assert.equal(doc.activeElement, leave ? outside : trigger);
    assert.equal(details('ops').length, 0);
    await flush();
    assert.equal(details('ops').length, 1);
    assert.equal(el.section.blocks[2].id, 'q');
    if (leave) {
      assert.equal(doc.activeElement, outside);
      assert.equal(draftBox(el), null);
      assert.equal(status(el).textContent, 'Added Quote.');
    } else {
      const quote = draftBox(el);
      assert.ok(quote);
      assert.equal(doc.activeElement, quote);
      assert.deepEqual([quote.selectionStart, quote.selectionEnd], [0, quote.value.length]);
    }
  });
}
