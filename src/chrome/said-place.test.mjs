// What stands in the bar's one place for words: one thing at a time, the most important first, and it comes back.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { ORDER, putSaid, writeLine } from './said-place.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the first in order that has words is shown, and what it covered comes back', async t => {
  const { window } = new JSDOM('<main><div data-slot="agility-bar"><a>Undo</a></div></main>');
  t.after(() => window.close());
  const { document } = window, editor = document.querySelector('main'), nodes = {};
  // The last first: the order is not the one they come in.
  for (const kind of [...ORDER].reverse()) {
    const words = nodes[kind] = document.createElement('p'), button = document.createElement('ui-button');
    ok(putSaid(editor, [words, button], kind));
  }
  const shown = async () => {
    await new Promise(done => setTimeout(done));
    return ORDER.filter(kind => nodes[kind].parentElement.style.display === 'flex');
  };
  deepEqual(await shown(), []);
  for (const kind of [...ORDER].reverse()) {
    nodes[kind].textContent = kind + ' words';
    deepEqual(await shown(), [kind], 'only this one');
  }
  equal(nodes.page.nextElementSibling.style.visibility, 'hidden', 'its button takes no focus meanwhile');
  for (const kind of ORDER) {
    deepEqual(await shown(), [kind]);
    nodes[kind].textContent = '';
  }
  deepEqual(await shown(), []);
});

test('a kind that changes with the words, and words that are not shown but read out', async t => {
  const { window } = new JSDOM('<main><div data-slot="agility-bar"></div></main>');
  t.after(() => window.close());
  const { document } = window, editor = document.querySelector('main');
  const [saving, note] = ['p', 'p'].map(tag => document.createElement(tag));
  putSaid(editor, [saving], () => saving.hasAttribute('data-saving') ? 'saving' : 'error');
  putSaid(editor, [note], 'note');
  saving.toggleAttribute('data-saving', true);
  saving.textContent = 'Saving…';
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { get: () => 20 });
  writeLine(note, 'Moved Heading. Block 2 of 5. The phone page follows.', { shown: 'Moved to block 2 of 5.' });
  await new Promise(done => setTimeout(done));
  equal(note.parentElement.style.display, 'flex');
  equal(note.dataset.said, 'Moved to block 2 of 5.');
  equal(note.textContent, 'Moved Heading. Block 2 of 5. The phone page follows.');
  saving.toggleAttribute('data-saving', false);
  await new Promise(done => setTimeout(done));
  equal(saving.parentElement.style.display, 'flex', 'an error goes before it');
});
