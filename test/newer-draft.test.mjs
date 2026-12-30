// The server accepts a token the editor cannot draw. A load must take the page and its revision together.
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { readDraftBody } from '../scripts/lib/draft.mjs';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { readStoredSection } from '../src/model/migrate-section.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const KEPT = 'agility:standalone-history:v1:/api/draft';
const MINE = ['Draft saved', 'Another paragraph mine'];
const WHY = 'This page changed somewhere else, so your last edit wasn’t saved.';
const UNREADABLE = 'This editor can’t read that page.';

/** @typedef {Awaited<ReturnType<typeof ownPage>>} Page */
function unreadable(/** @type {any} */ draft) {
  draft.section.layout.grid.gap = 'token:gap.xl';
  equal(readDraftBody(draft, []).error, undefined, 'the dev server accepts the page');
  match(readStoredSection(draft.section).fault ?? '', /^section\.layout\.grid\.gap: token:gap\.xl /);
}

/** @param {Page} p @param {string} method */
async function answer(p, method) {
  deepEqual([p.s.waiting(), p.s.asked.at(-1)], [1, method + ' /api/draft']);
  await p.s.answer();
}

/** @param {import('node:test').TestContext} t */
async function conflict(t) {
  const p = await ownPage(t), { s, editor } = p;
  await p.write('h1', ' saved');
  await answer(p, 'PUT');
  equal(p.stored()[0], 'Draft saved');
  s.theirs('Their first edit');
  s.theirs('Their newer words');
  s.page.fields = [{ name: 'intro', title: 'Intro', type: 'string' }];
  s.page.values = { intro: 'Their field' };
  unreadable(s.page);
  await p.write('p1', ' mine');
  await answer(p, 'PUT'); // refused, so the shell reads whose change it was
  await answer(p, 'GET');
  equal(s.waiting(), 0);
  deepEqual(p.words(), MINE);
  deepEqual(p.stored(), ['Their newer words', 'Another paragraph']);
  notEqual(editor.rev, s.page.rev, 'the local revision differs from the one on the server');
  equal(editor.getAttribute('draft-unsaved'), 'conflict');
  equal(p.byId('draft-error').textContent, WHY);
  return p;
}

async function load(/** @type {Page} */ p) {
  const before = p.s.asked.length;
  ok(await p.press(p.byId('load-newer')));
  match(p.question(), /Your unsaved edit will be lost/);
  equal(p.s.asked.length, before);
  await p.say('load');
  equal(p.editor.getAttribute('draft-saving'), 'load');
  await answer(p, 'GET');
  equal(p.s.waiting(), 0);
  equal(p.editor.hasAttribute('draft-saving'), false);
}

test('after a refused Load the next edit cannot overwrite the newer page', async (t) => {
  const p = await conflict(t), { s } = p;
  const newer = structuredClone(s.page);
  await load(p);
  const before = s.asked.length;
  await p.write('h1', ' again');
  equal(p.words()[0], 'Draft saved again', 'the author really did write on');
  if (s.waiting()) await answer(p, 'PUT'); // let an erroneous save reach the server
  deepEqual(s.page, newer, 'their words and revision survived');
  deepEqual(s.asked.slice(before), [], 'no save was sent');
});

test('a refused Load keeps the page, Undo and its saved steps, the conflict and the way on', async (t) => {
  const p = await conflict(t), { editor } = p;
  const kept = () => p.document.defaultView.sessionStorage.getItem(KEPT);
  const history = () => editor[STANDALONE_HISTORY]().snapshot(Infinity);
  const page = () => [editor.rev, editor.section, editor.fields, editor.values];
  const was = structuredClone(page()), steps = history(), stored = kept();
  ok(stored && JSON.parse(stored).undo.length, 'Undo was stored for a reload');
  ok(steps.undo.length, 'there is an edit to undo here');
  await load(p);
  equal(kept(), stored);
  deepEqual(history(), steps);
  deepEqual(page(), was);
  equal(editor.getAttribute('draft-unsaved'), 'conflict');
  const message = `Could not load the newer version. The page is unchanged. ${UNREADABLE} ${WHY}`;
  ok(p.line().includes(message), p.line());
  equal(p.at(), p.byId('load-newer').querySelector('button'));
  equal(p.byId('copy-edit').hidden, false);
  ok(p.asks());
  editor.undo();
  await settled();
  deepEqual(p.words(), ['Draft saved', 'Another paragraph']);
  equal(p.s.waiting(), 0);
});

test('a readable first Load replaces the page, a later unreadable one does not', async (t) => {
  const p = await conflict(t), { s, editor } = p;
  s.theirs('Ready before Load');
  s.page.section.layout.grid.gap = 'token:gap.m';
  ok(readStoredSection(s.page.section).section);
  await load(p);
  deepEqual([editor.section, editor.rev], [s.page.section, s.page.rev]);
  equal(editor.hasAttribute('draft-unsaved'), false);
  s.theirs('Another change');
  unreadable(s.page);
  await p.write('p1', ' more');
  await answer(p, 'PUT');
  await answer(p, 'GET');
  equal(editor.getAttribute('draft-unsaved'), 'conflict');
  deepEqual(p.words(), ['Ready before Load', 'Another paragraph more']);
  await load(p);
  equal(editor.getAttribute('draft-unsaved'), 'conflict');
  deepEqual(p.words(), ['Ready before Load', 'Another paragraph more']);
});

test('Load can be tried again, and only a readable version becomes the base of the next save', async (t) => {
  const p = await conflict(t), { editor, s } = p;
  await load(p);
  equal(editor.getAttribute('draft-unsaved'), 'conflict');
  s.theirs('Their corrected page');
  s.page.section.layout.grid.gap = 'token:gap.l';
  ok(readStoredSection(s.page.section).section);
  await load(p);
  deepEqual([editor.section, editor.fields, editor.values, editor.rev],
    [s.page.section, s.page.fields, s.page.values, s.page.rev]);
  equal(editor.hasAttribute('draft-unsaved'), false);
  equal(p.byId('draft-error').textContent, '');
  equal(editor[STANDALONE_HISTORY]().steps('undo').length, 0);
  equal(p.document.defaultView.sessionStorage.getItem(KEPT), null);
  await p.write('p1', ' added');
  await answer(p, 'PUT');
  deepEqual(p.stored(), ['Their corrected page', 'Another paragraph added']);
  equal(s.waiting(), 0);
});

test('the first load of an unreadable draft leaves the page read-only', async (t) => {
  const section = initialPage().sections[0];
  unreadable({ section });
  const p = await ownPage(t, section);
  deepEqual(p.s.asked, ['GET /api/draft']);
  equal(p.editor.section, null);
  equal(p.editor.readOnly, true);
  equal(p.byId('draft-error').textContent, UNREADABLE);
});

test('an unreadable Undo reset stops saves until Load can read the restored page', async (t) => {
  const p = await ownPage(t), { s } = p;
  await p.write('h1', ' mine');
  await s.settle();
  await p.reset();
  await s.settle();
  deepEqual(p.words(), ['Draft', 'Another paragraph']);
  await p.press(p.undoButton());
  let page = s.page;
  Object.defineProperty(s, 'page', { configurable: true, get: () => page, set(/** @type {any} */ next) {
    unreadable(next);
    page = next;
  } });
  await answer(p, 'PUT');
  Object.defineProperty(s, 'page', { configurable: true, enumerable: true, writable: true, value: page });
  equal(s.waiting(), 0);
  deepEqual(p.stored(), ['Draft mine', 'Another paragraph'], 'the server has taken it');
  deepEqual(p.words(), ['Draft', 'Another paragraph'], 'the editor can’t show it');
  await p.write('p1', ' more');
  if (s.waiting()) await answer(p, 'PUT');
  deepEqual(p.stored(), ['Draft mine', 'Another paragraph']);
  deepEqual(p.words(), ['Draft', 'Another paragraph more']);
  async function retryLoad() {
    ok(await p.press(p.byId('load-newer')));
    match(p.question(), /Copy my edit/);
    await p.say('load');
    await answer(p, 'GET');
  }
  await retryLoad();
  match(p.line(), /Could not load.*can’t read/);
  ok(!p.line().includes('changed somewhere else'));
  equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
  s.page.section.layout.grid.gap = 'token:gap.m';
  await retryLoad();
  deepEqual(p.words(), ['Draft mine', 'Another paragraph']);
  equal(p.editor.hasAttribute('draft-unsaved'), false);
});
