import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  box, createM1Page, dispatchFrom, edits, editing, field, flush, key, status, words,
} from './text-edit-harness.mjs';

// The in-place text box opens on the stored words, leaves an IME alone, and says what it refuses.

test('the box opens on the stored words: never the label or the content it shows in their place', async () => {
  const section = createM1Page();
  delete section.blocks[1].text;
  section.blocks[1].content = 'Shown from content';
  const shown = editing('p1', section);
  assert.equal(shown.area.value, '', 'the stored text is empty, so the box is');
  assert.equal(shown.area.placeholder, 'Shown from content');
  dispatchFrom(shown.area, 'blur');
  await flush();
  assert.deepEqual(shown.details('ops'), [], 'leaving the empty box writes nothing');
  assert.equal(words(shown.el, 'p1'), 'Shown from content');
  const typed = editing('p1', section);
  typed.area.value = 'Mine';
  key(typed.area, 'Enter', { metaKey: true });
  assert.deepEqual(edits(typed.details), [[{ op: 'patch-block', id: 'p1', set: { text: 'Mine' }, area: undefined }]]);
  assert.equal(field(typed.el, 'p1', 'content'), 'Shown from content', 'content is never copied into text');

  delete section.blocks[1].content;
  const labelled = editing('p1', section);
  assert.equal(labelled.area.value, '');
  assert.equal(labelled.area.placeholder, 'Paragraph', 'the name shows as a placeholder, never the id or words');
  key(labelled.area, 'Enter', { metaKey: true });
  assert.equal(field(labelled.el, 'p1', 'text'), undefined);

  const spaced = createM1Page();
  spaced.blocks[0].heading = '  Welcome ';
  const same = editing('h1', spaced);
  assert.equal(same.area.value, '  Welcome ');
  key(same.area, 'Enter');
  assert.deepEqual(same.details('ops'), [], 'the same words, cleaned, are no undo step');
  assert.equal(same.el.undo(), false);
});

test('an IME still composing keeps Enter and Esc: isComposing and Safari keyCode 229', () => {
  const { el, doc, details, area } = editing('h1');
  area.value = 'Hel';
  for (const props of [{ isComposing: true }, { keyCode: 229 }]) {
    assert.equal(key(area, 'Enter', props).defaultPrevented, false);
    assert.equal(key(area, 'Escape', props).defaultPrevented, false);
    assert.equal(box(el, 'h1'), area);
  }
  assert.deepEqual(details('ops'), []);
  key(area, 'Escape');
  assert.equal(key(doc.activeElement, 'Enter', { keyCode: 229 }).defaultPrevented, false);
  assert.equal(box(el, 'h1'), undefined, 'a composing Enter on the block opens nothing');
});

test('Esc stops at the box, and a blank Enter is announced, not only marked invalid', () => {
  const { el, area } = editing('h1');
  area.value = ' ';
  key(area, 'Enter');
  const live = status(el);
  assert.equal(live.getAttribute('role'), 'alert');
  assert.match(live.textContent, /^Hero cannot be empty/);
  assert.equal(area.getAttribute('aria-errormessage'), live.id);
  dispatchFrom(area, 'input');
  assert.equal(area.hasAttribute('aria-errormessage'), false);
  const esc = key(area, 'Escape');
  assert.equal(esc.defaultPrevented, true);
  assert.equal(esc.cancelBubble, true);
});

test('leaving the window keeps the box open; coming back and pressing Enter commits', async () => {
  const { el, doc, details, area } = editing('h1');
  area.value = 'Hello';
  /** @type {any} */ (doc).hasFocus = () => false;
  dispatchFrom(area, 'blur');
  await flush();
  assert.equal(box(el, 'h1'), area);
  assert.deepEqual(details('ops'), []);
  /** @type {any} */ (doc).hasFocus = () => true;
  key(area, 'Enter');
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
});
