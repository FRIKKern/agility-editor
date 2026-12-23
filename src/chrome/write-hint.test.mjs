// How to begin is said in the bar until the first change, not read out, and never in the place of "Page not checked
// yet" or of what the check found.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { panelPage } from '../../test-support/panel-page.mjs';
import { putSaid } from './said-place.js';
import { BEGIN, mountWriteHint } from './write-hint.js';

test('it stands until the first change, also while a block is chosen, and does not come back', async (t) => {
  const i = panelPage(t);
  mountWriteHint(i.doc, i.editor);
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

test('Page not checked yet is said with it, and what the check found alone', async (t) => {
  const i = panelPage(t), found = i.doc.createElement('p');
  mountWriteHint(i.doc, i.editor);
  found.dataset.slot = 'agility-found';
  putSaid(i.editor, [found], 'check');
  found.textContent = 'Page not checked yet';
  await sleep(5);
  equal(await i.said(), `Page not checked yet. ${BEGIN}`);
  found.textContent = '2 problems on Web';
  await sleep(5);
  equal(await i.said(), '2 problems on Web');
});
