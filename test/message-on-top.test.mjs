// What the page says stands in the row at the top on Agility's own page, outside the editor
// (../src/chrome/standalone-header.js). It is still said, kept and taken away as in the editor's own bar
// (old-words.test.mjs): how a text ends goes with the text, and nothing covers what became of the author's words.
// Without a browser.
import { doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { ownPage, settled } from '../test-support/own-page.mjs';
import { pageWith } from '../test-support/old-words.mjs';
import { sayGone } from '../src/chrome/fields-said.js';
import { READ } from '../src/chrome/form-said.js';

const REPLACED = /This text also had other words or formatting that the page didn’t show\. They were replaced\./;
/** A text that also holds words the page doesn't show. @param {string} id */
const old = (id) => ({ type: 'paragraph', id, text: 'Old words', content: [{ type: 'text', value: 'Hidden' }] });

/** @param {any} t @param {any} [start] */
async function open(t, start) {
  const p = await ownPage(t, start, {}, { sheet: true, header: true });
  ok(p.document.querySelector('.top nav [data-slot=agility-said-line]'), 'the place for messages is in the row');
  return { ...p, writes: () => p.at().matches('[data-slot=agility-text]'),
    text: (/** @type {string} */ id) => p.editor.section.blocks.find((/** @type {any} */ b) => b.id === id).text };
}

test('that hidden words were replaced stays when the next text is left, and goes with its first letter', async (t) => {
  const p = await open(t, pageWith(old('b'), old('c')));
  // The first text on this machine has the help.
  await p.write('last', '');
  await p.write('b', '!', 'Enter');
  await p.s.settle();
  equal(p.text('b'), 'Old words!');
  ok(p.writes() && p.at().value === '', 'a new text is open below');
  match(p.line(), REPLACED);
  await p.key('Escape');
  equal(p.writes(), false);
  match(p.line(), REPLACED, 'left without a letter');

  await p.write('c', '!', 'Enter');
  await p.s.settle();
  match(p.line(), REPLACED);
  await p.type('N');
  doesNotMatch(p.line(), REPLACED, 'the first letter ends it');
});

for (const first of [true, false]) {
  const says = first ? /^Added Quote\. .*Esc saves/ : /^Added Quote\.$/;
  test(`what was added${first ? ', and how its text ends,' : ''} goes when the text is closed`, async (t) => {
    const p = await open(t);
    if (!first) await p.write('p1', '');
    // As + Block does it, with the focus off the page's blocks.
    p.at().blur();
    p.editor.apply({ op: 'insert-after', afterId: 'p1', block: { type: 'quote', id: 'q', text: 'A quote' } },
      'Inserted Quote', 'q');
    await p.s.settle();
    ok(p.writes(), 'its text is open');
    match(p.line(), says);
    await p.key('Escape');
    equal(p.writes(), false);
    doesNotMatch(p.line(), /Added|saves/);
  });
}

test('replaced words never cover that the form’s words aren’t applied', async (t) => {
  const p = await open(t, pageWith(old('b'))), { document } = p;
  await p.write('b', '');
  p.editor.focusBlock('last');
  await settled();
  /** @type {any} */ (document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]')).click();
  await settled();
  // The box itself: the <ui-input> round it has the same name, and an address put there is in no box.
  const link = /** @type {any} */ (document.querySelector('[role=group] input[aria-label="Link URL"]'));
  link.focus();
  link.value = 'https://example.org';
  link.dispatchEvent(new Event('input', { bubbles: true }));
  p.editor.focusBlock('b');
  await settled();
  const waits = /isn’t applied: Press Apply link/;
  match(p.line(), waits);
  await p.write('b', '!');
  await p.s.settle();
  equal(p.text('b'), 'Old words!');
  match(p.line(), waits);
  doesNotMatch(p.line(), REPLACED);
});

test('nor that words are gone, also once there has been time to read it', async (t) => {
  const p = await open(t, pageWith(old('b')));
  await p.write('b', '');
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  sayGone(p.editor, 'My words', false);
  await settled();
  const gone = /words you hadn’t applied there are gone: My words/;
  match(p.line(), gone);
  t.mock.timers.tick(READ + 1000);
  await p.write('b', '!');
  await p.s.settle();
  equal(p.text('b'), 'Old words!');
  match(p.line(), gone);
  doesNotMatch(p.line(), REPLACED);
});
