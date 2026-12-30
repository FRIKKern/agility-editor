// The server accepts a token the editor cannot draw. A load must take the page and its revision together.
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { readDraftBody } from '../scripts/lib/draft.mjs';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { readStoredSection } from '../src/model/migrate-section.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';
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

test('an edit after an unreadable Undo reset cannot overwrite the restored words', async (t) => {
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
  equal(s.waiting(), 0, 'no save is sent');
  deepEqual(p.stored(), ['Draft mine', 'Another paragraph']);
  match(p.line(), /^Draft not saved.*can’t read the page returned by Undo reset. Press Undo reset again/);
  ok(p.asks());
});

// Only the reply is unreadable. A later GET sees the page that was sent.
async function badReply(p, reset = false) {
  let reply;
  fetch.mock.mockImplementation(async (...args) => {
    const response = await p.s.fetch(...args);
    if (!args[1]?.method) return response;
    fetch.mock.mockImplementation(p.s.fetch);
    reply = await response.json();
    reply.section.layout.grid.gap = 'token:gap.xl';
    return Response.json(reply);
  });
  if (reset) await p.reset();
  else ok(await p.press(p.undoButton()));
  await p.s.settle();
  equal(p.s.asked.at(-1), reset ? 'POST /api/reset' : 'PUT /api/draft');
  equal(reply.rev, p.s.page.rev);
  match(readStoredSection(reply.section).fault, /token:gap.xl/);
}

for (const reset of [true, false]) {
  test(`Undo reset brings back all four blocks after an unreadable ${reset ? 'Reset' : 'Undo reset'}`, async t => {
    const section = initialPage().sections[0];
    section.blocks.push({ id: 'go', type: 'button', name: 'Visit' }, { id: 't', type: 'table', rows: [[false, true]] });
    for (const { places } of Object.values(section.layout.frames)) {
      places.go = { area: [8, 1, 9, 5] };
      places.t = { area: [9, 1, 10, 5] };
    }
    const p = await ownPage(t, undefined, { section, start: false });
    deepEqual(p.editor.section, section);
    if (reset) await badReply(p, true);
    else {
      await p.reset();
      await p.s.settle();
      const rev = p.editor.rev;
      await badReply(p);
      deepEqual(p.s.page.section, section);
      equal(p.line(), 'This editor can’t read the page returned by Undo reset. Press Undo reset again. [Undo reset]');
      equal(p.editor.rev, rev);
      equal(p.editor.section.blocks.length, 2);
      ok(p.asks());
      equal(await p.press(p.byId('retry-save')), false);
    }
    ok(await p.press(p.undoButton()));
    await p.s.settle();
    deepEqual(p.editor.section, section);
    deepEqual(p.s.page.section, section);
    equal(p.editor.rev, p.s.page.rev);
    equal(p.asks(), false);
  });
}

test('Reset after an unreadable Undo reset resets the page, and edits are saved again', async t => {
  const p = await ownPage(t), { s } = p;
  await p.write('h1', ' mine');
  await s.settle();
  await p.reset();
  await s.settle();
  await badReply(p);
  await p.reset();
  await s.settle();
  match(p.line(), /^The page is back to how it started/);
  await p.write('p1', ' more');
  await s.settle();
  deepEqual(p.stored(), ['Draft', 'Another paragraph more']);
  equal(p.asks(), false);
});

test('after an unreadable Undo reset every way on leads to Undo reset, not to Retry save', async t => {
  const p = await ownPage(t, undefined, {}, { header: true, sheet: true }), { s } = p;
  await p.write('h1', ' mine');
  await s.settle();
  await p.reset();
  await s.settle();
  await badReply(p);
  await p.write('p1', ' more');
  await s.settle();
  match(p.line(), /^Draft not saved.*Press Undo reset again. \[Undo reset\]$/);
  const button = (/** @type {string} */ at) => /** @type {any} */ (p.document.querySelector(at));
  equal(button('[data-slot=agility-publish] [data-slot=button]').title, 'Press Undo reset first');
  button('#check [data-slot=button]').dispatchEvent(new view.MouseEvent('click',
    { bubbles: true, cancelable: true, detail: 1 }));
  await settled();
  equal(p.document.activeElement?.closest('ui-button')?.id, 'undo-reset');
});

for (const stored of [true, false]) {
  test(`a Reset without an answer after an unreadable Undo reset, ${stored ? '' : 'not '}stored`, async t => {
    const p = await ownPage(t), { s } = p;
    await p.write('h1', ' mine');
    await s.settle();
    await p.reset();
    await s.settle();
    await badReply(p);
    await p.reset();
    await answer(p, 'GET');
    await s.answer(stored ? 'after' : 'before');
    match(p.line(), /There was no answer. Press Undo reset again. \[Undo reset\]$/);
    await p.write('p1', ' more');
    await s.settle();
    deepEqual(p.stored(), stored ? ['Draft', 'Another paragraph more'] : ['Draft mine', 'Another paragraph']);
    equal(p.asks(), !stored);
    if (!stored) match(p.line(), /^Draft not saved.*Press Undo reset again. \[Undo reset\]$/);
  });
}

test('Undo reset again brings the page back also when a save failed just before the unreadable answer', async t => {
  const p = await ownPage(t), { s } = p;
  await p.write('h1', ' mine');
  await s.settle();
  await p.reset();
  await s.settle();
  await p.write('p1', ' more');
  await s.answer('before');
  match(p.line(), /^Draft not saved/);
  fetch.mock.mockImplementation(async (...args) => {
    const response = await s.fetch(...args);
    if (!args[1]?.method) return response;
    fetch.mock.mockImplementation(s.fetch);
    const reply = await response.json();
    reply.section.layout.grid.gap = 'token:gap.xl';
    return Response.json(reply);
  });
  for (const said of [/Press Undo reset again/, /^Reset undone/]) {
    ok(await p.press(p.undoButton()));
    await p.say('undo');
    await s.settle();
    match(p.line(), said);
  }
  deepEqual(p.words(), ['Draft mine', 'Another paragraph']);
  equal(p.asks(), false);
});

test('a page that grew too big to read is not said to be back, and the next edit does not go over it', async t => {
  const section = initialPage().sections[0];
  section.blocks[1].pad = Array(249918).fill(0);
  equal(readStoredSection(section).fault, undefined, 'it can be opened');
  const p = await ownPage(t, section), { s } = p;
  p.editor.apply({ op: 'insert-after', afterId: 'p1', block: { id: 'p2', type: 'paragraph', text: 'Added' } });
  await s.settle();
  ok(readStoredSection(s.page.section).fault, 'with one block more it can’t');
  await p.reset();
  await s.settle();
  ok(await p.press(p.undoButton()));
  await s.settle();
  match(p.line(), /can’t read the page returned by Undo reset/);
  await p.write('h1', ' more');
  await s.settle();
  equal(p.words()[0], 'Draft more');
  deepEqual(p.stored(), ['Draft', 'Another paragraph', 'Added']);
  ok(p.asks());
});
