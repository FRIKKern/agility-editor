// How to begin is said in the bar until the first change, not read out, and never in the place of "Page not checked
// yet" or of what the check found.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createNewPage } from '../model/new-page.js';
import { panelPage } from '../../test-support/panel-page.mjs';
import { putSaid } from './said-place.js';
import { BEGIN, BEGIN_TOUCH, mountWriteHint } from './write-hint.js';

/** The author's first press: with a mouse, or a finger. @param {Document} doc @param {string} pointerType */
const use = (doc, pointerType) => doc.body.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }),
  { pointerType }));

test('it stands until the first change, also while a block is chosen, and does not come back', async (t) => {
  const i = panelPage(t);
  mountWriteHint(i.doc, i.editor);
  use(i.doc, 'touch');
  equal(await i.said(), BEGIN_TOUCH);
  use(i.doc, 'mouse');
  equal(await i.said(), BEGIN);
  equal(i.doc.querySelector('[data-slot=agility-said-aloud]')?.textContent, '');
  i.select('p1');
  equal(await i.said(), BEGIN);
  i.answer.textContent = 'Undo starts over.';
  equal(await i.said(), 'Undo starts over.', 'what came later goes before it');
  i.answer.textContent = '';
  i.editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } });
  equal(await i.said(), '');
  i.editor.undo();
  i.select();
  equal((await i.said()).includes(BEGIN), false);
});

test('a page with nothing written on it says how to begin itself: no hint, by mouse or by touch', async (t) => {
  const i = panelPage(t), full = i.editor.section;
  i.editor.section = createNewPage();
  mountWriteHint(i.doc, i.editor);
  for (const hand of ['mouse', 'touch', 'mouse']) {
    use(i.doc, hand);
    equal(await i.said(), '', hand);
  }
  // Another page comes in its place, as when the editor opens, and then a blank one. Nobody has chosen anything.
  i.editor.section = full;
  await sleep(5);
  equal(await i.said(), BEGIN);
  i.editor.section = createNewPage();
  await sleep(5);
  equal(await i.said(), '');
});

test('while a text is open the author has begun: no hint, and it is back when nothing was changed', async (t) => {
  const i = panelPage(t);
  mountWriteHint(i.doc, i.editor);
  use(i.doc, 'mouse');
  equal(await i.said(), BEGIN);
  i.editor.focusBlock('p1');
  i.doc.querySelector('[data-block-id=p1]')?.dispatchEvent(new CustomEvent('dblclick', { bubbles: true }));
  await sleep(5);
  const text = /** @type {HTMLElement} */ (i.doc.querySelector('[data-slot=agility-text]'));
  equal((await i.said()).includes(BEGIN), false);
  i.key(text, 'Escape');
  await sleep(5);
  equal(await i.said(), BEGIN);
});

test('written and emptied again: no hint then either', async (t) => {
  const i = panelPage(t);
  i.editor.section = createNewPage();
  mountWriteHint(i.doc, i.editor);
  use(i.doc, 'touch');
  i.editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } });
  equal((await i.said()).includes('write.'), false);
  i.editor.undo();
  equal(i.block('h1').heading, '');
  i.select();
  equal((await i.said()).includes('write.'), false);
});

test('Page not checked yet is said with it, and what the check found alone', async (t) => {
  const i = panelPage(t), found = i.doc.createElement('p');
  mountWriteHint(i.doc, i.editor);
  use(i.doc, 'mouse');
  found.dataset.slot = 'agility-found';
  putSaid(i.editor, [found], 'check');
  found.textContent = 'Page not checked yet';
  await sleep(5);
  equal(await i.said(), `Page not checked yet. ${BEGIN}`);
  found.textContent = '2 problems on Web';
  await sleep(5);
  equal(await i.said(), '2 problems on Web');
});

test('a line that stands, as Saved., goes before it', async (t) => {
  const i = panelPage(t), saved = i.doc.createElement('p');
  putSaid(i.editor, [saved], 'saving');
  mountWriteHint(i.doc, i.editor);
  use(i.doc, 'mouse');
  saved.textContent = 'Saved.';
  equal(await i.said(), 'Saved.');
  saved.textContent = '';
  equal(await i.said(), BEGIN);
});
