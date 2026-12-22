// The standalone page's status line with Barkpark behind it (`draftStore`), over recorded answers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { barkparkDraft } from '@agility/editor/barkpark';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { answering, leaving, long, NAME, RAW } from '../test-support/save-answers.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')),
  { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
await import('../src/element/bp-agility.js');
const template = document.body.cloneNode(true);
const NOT_SAVED = 'Draft not saved. Your edits are still here. ';
const TEXT = (/** @type {number} */ now) =>
  `${NAME}: the text can be at most 500 characters, now ${now}. Shorten it.`;

async function boot(t) {
  document.body.replaceWith(template.cloneNode(true));
  const leave = leaving(window, t);
  const backend = answering();
  const get = (/** @type {string} */ selector) => /** @type {any} */ (document.querySelector(selector));
  const editor = get('bp-agility');
  editor.draftStore = barkparkDraft(backend.options);
  await bootStandalone(editor);
  const settle = async () => { for (let i = 0; i < 5; i++) await setImmediate(); };
  const write = async (/** @type {string} */ text) => {
    assert.ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
    await settle();
  };
  return { backend, get, editor, leave, settle, write, status: get('#draft-error'), retry: get('#retry-save'),
    words: () => editor.section.blocks[1].text, kept: () => backend.page.sections[0].blocks[1].text,
    goTo: () => [...document.querySelectorAll('[data-slot=agility-go-to-fix]:not([hidden]) ui-button')] };
}

test('standalone: saved with something to fix is calm, reachable and gone after a good save', async (t) => {
  const { backend, editor, leave, write, status, retry, kept, goTo } = await boot(t);
  backend.answer = 'production-several';
  await write(long(612));
  assert.equal(kept(), long(612));
  const lines = status.textContent.split('\n');
  assert.deepEqual(lines.slice(0, 2), ['Saved.', 'This must be fixed before the page can be published:']);
  assert.equal(lines[3], TEXT(612));
  assert.doesNotMatch(status.textContent, RAW);
  assert.equal(retry.hidden, true);
  assert.equal(editor.hasAttribute('draft-unsaved'), false);
  assert.equal(leave(), false);
  assert.deepEqual(goTo().map((part) => part.textContent),
    ['Go to ' + NAME, 'Go to Action “Return to the top”']);
  goTo()[0].querySelector('[data-slot=button]').click();
  assert.deepEqual(editor.selected, ['p1']);
  assert.equal(document.activeElement.closest('[data-block-id]')?.getAttribute('data-block-id'), 'p1');
  await write(long(611));
  assert.equal(status.textContent.split('\n')[3], TEXT(611));
  assert.equal(status.getAttribute('aria-live'), 'off', 'only the count changed');
  backend.answer = undefined;
  await write('Short');
  assert.equal(status.textContent, '');
  assert.equal(goTo().length, 0);
});

test('standalone: a refused save names the field, keeps the words and Undo, and Retry clears it', async (t) => {
  const { backend, editor, leave, settle, write, status, retry, words, kept, goTo } = await boot(t);
  const before = words();
  backend.answer = 'strict-several';
  await write(long(612));
  assert.equal(status.textContent.startsWith(NOT_SAVED + 'Barkpark rejected this page.'), true, status.textContent);
  assert.ok(status.textContent.includes(TEXT(612)));
  assert.doesNotMatch(status.textContent, RAW);
  assert.equal(leave(), true);
  assert.equal(goTo().length, 1);
  assert.deepEqual([words(), kept()], [long(612), before]);
  const applied = editor.apply({ op: 'patch-block', id: 'p1', set: { text: long(611) } }, 'Edited');
  assert.ok(applied);
  assert.equal(status.textContent.startsWith(NOT_SAVED), true, 'the error stays while the next save runs');
  await settle();
  assert.equal(status.getAttribute('aria-live'), 'off');
  editor.undo();
  await settle();
  assert.equal(words(), long(612));
  backend.answer = undefined;
  retry.dispatchEvent(new Event('action'));
  assert.equal(status.textContent, 'Saving…');
  await settle();
  assert.equal(status.textContent, 'Saved.');
  assert.equal(kept(), long(612));
  assert.equal(leave(), false);
  assert.equal(goTo().length, 0);
});

test('standalone: each other refusal has its own sentence', async (t) => {
  const { backend, leave, write, status } = await boot(t);
  let count = 0;
  for (const [answer, why] of /** @type {[any, RegExp][]} */ ([
    ['production-too-large', /too big for Barkpark: 11\.5 MB, and it can be at most 10 MB/],
    ['production-too-many', /too many saves right now\. Try again in a moment\.$/],
    [() => new Response('<h1>', { status: 500 }), /had a problem, so the save isn’t confirmed/],
    [() => { throw new TypeError('Failed to fetch'); }, /Could not reach Barkpark\./],
  ])) {
    backend.answer = answer;
    await write('Words ' + ++count);
    assert.equal(status.textContent.startsWith(NOT_SAVED), true);
    assert.match(status.textContent, why);
    assert.equal(leave(), true);
  }
  backend.answer = undefined;
  await write('Words to keep');
  assert.equal(status.textContent, 'Saved.');
  assert.equal(leave(), false);
});
