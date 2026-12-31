import assert from 'node:assert/strict';
import test from 'node:test';
import { readerProofNotes } from '../scripts/lib/dev-live-page.mjs';
import { passingHeadings, SURFACES_EVENT } from '../src/chrome/proof-headline.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { wordsFor } from '../src/element/check-done.js';
import { createM1Page } from '../src/model/m1-page.js';
import { createNewPage, titleFirst } from '../src/model/new-page.js';
import { applyBlockPatch } from '../src/ops/patch-block.js';
import { applyTurnInto } from '../src/ops/turn-into.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

test('Check page names the empty title even when a second level 1 heading is visible', async (t) => {
  const text = applyBlockPatch(createNewPage(), { op: 'patch-block', id: 'p1', set: { text: 'Hill walks' } });
  const turn = applyTurnInto(text.section, { op: 'turn-into', id: 'p1', type: 'heading', map: { text: 'text' },
    drops: [] });
  const { section } = applyBlockPatch(turn.section, { op: 'patch-block', id: 'p1', set: { level: 1 } });
  const { editor, s, byId, document, press } = await ownPage(t, section, {}, { header: true });
  s.hold = false;
  const diffs = [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 }));
  t.mock.method(globalThis, 'fetch', async (path, init) => path === '/api/proof'
    ? Response.json({ bundle: { rev: s.page.rev, status: 'pass', laws: [], diffs },
      ...readerProofNotes(s.page, [], false) }) : s.fetch(path, init));
  const check = async () => {
    assert.ok(await press(byId('check')));
    const detail = createSurfaceParity(s.page.section, [])();
    byId('proof-surfaces').dispatchEvent(new document.defaultView.CustomEvent(SURFACES_EVENT, { detail }));
    return byId('proof-state').textContent;
  };
  const why = () => document.querySelector('[data-slot=agility-publish] small').textContent;
  const again = () => document.querySelector('[data-slot=agility-publish-here]:not([hidden])');
  const result = await check();
  assert.equal(why(), 'Write a title first');
  assert.equal(editor.isProofClean(), false);
  assert.match(result, /^Write a title first/);
  assert.equal(again(), null);
  byId('proof-issues').querySelector('[data-slot=button]').click();
  assert.ok(editor.selected.includes('h1'));
  assert.ok(editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Outdoors' } }));
  await settled();
  assert.equal(await check(), 'Clean on Web, Email and Terminal');
  assert.ok(editor.isProofClean());
  assert.ok(again());
});

test('Show leads to the heading Publish request asks for, not to an older block with a heading of its own', () => {
  const old = { id: 'old', type: 'paragraph', heading: 'Welcome', level: 1, text: 'Hill walks' };
  const page = (/** @type {object[]} */ ...blocks) => /** @type {any} */ ({ id: 's', type: 'section', blocks });
  const empty = page(old, { id: 'title', type: 'heading', level: 2, heading: '' });
  assert.equal(titleFirst(empty), 'Write a title first');
  assert.deepEqual(passingHeadings(empty, []).rows.map(({ blockId, text }) => [blockId, text]),
    [['title', 'Write a title first.']]);
  const written = page(old, { id: 'title', type: 'heading', level: 2, heading: 'Outdoors' });
  assert.deepEqual([titleFirst(written), titleFirst(page(old))], ['', ''], 'Publish request accepts these, as before');
  assert.deepEqual([written, page(old)].map((section) => passingHeadings(section, [])),
    [{ first: '', rows: [] }, { first: '', rows: [] }]);
});

test('on the whole page, an empty title and an empty heading above it are both said, and Publish waits', async (t) => {
  const section = /** @type {any} */ (createM1Page());
  section.blocks[0] = { id: 'h1', type: 'heading', level: 2, heading: '' };
  section.blocks[1] = { id: 'p1', type: 'heading', level: 1, heading: '' };
  const { editor, s, byId, document, press } = await ownPage(t, section, {}, { header: true });
  s.hold = false;
  const diffs = [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 }));
  t.mock.method(globalThis, 'fetch', async (path, init) => path === '/api/proof'
    ? Response.json({ bundle: { rev: s.page.rev, status: 'pass', laws: [], diffs },
      ...readerProofNotes(s.page, [], false) }) : s.fetch(path, init));
  assert.ok(await press(byId('check')));
  assert.deepEqual([...document.querySelectorAll('#proof-issues > li')].map((row) => row.firstChild?.textContent),
    ['Write a title first.', 'The heading has no words yet, so the live page has no heading. Give it words.']);
  const state = byId('proof-state').textContent;
  assert.match(state, /^Write a title first · 1 warning on Web( · |$)/);
  assert.ok(wordsFor(state, 2)[0].startsWith('Check page is done: Write a title first · 1 warning on Web'), 'read out');
  assert.equal(document.querySelector('[data-slot=agility-publish] small')?.textContent, 'Write a title first');
  assert.equal(editor.isProofClean(), false, 'Publish request is held, as before');
  assert.equal(document.querySelector('[data-slot=agility-publish-here]:not([hidden])'), null);
});
