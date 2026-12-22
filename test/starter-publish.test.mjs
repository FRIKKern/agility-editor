// A page with a template's words left in it is never published, whoever asks, and the author is taken to them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { barkparkDraft } from '@agility/editor/barkpark';
import { fullPage, withWords } from '../test-support/barkpark-rows.mjs';
import { mountPublishWhy } from '../src/chrome/publish-why.js';
import { publisher, savedDraft } from '../test-support/barkpark-publish.mjs';
import { document, mountPanel as mount, SEND, STEP } from '../test-support/publish-panel.mjs';

const WORDS = 'Write a paragraph.', GO = 'Go to Paragraph “Write a paragraph”';
const SAYS = '1 block still has starter words: “Write a paragraph”. Write something else there, or delete the block.';
const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), (error) => error);
const block = (/** @type {any} */ app) => app.editor.section.blocks.find((/** @type {any} */ { id }) => id === 'p1');

test('the panel says how many are left, one press goes to the first, and there is no button to publish', async (t) => {
  const { server, app, status, buttons, press, write, check } = await mount(t, { draft: savedDraft(WORDS) });
  assert.deepEqual([status.textContent, buttons()], [SAYS, [GO]]);
  assert.equal(app.publishBlock, SAYS);
  assert.deepEqual(app.publishFix, [{ id: 'p1', name: 'Paragraph “Write a paragraph”' }]);
  await press(GO);
  assert.deepEqual([app.editor.selected, document.activeElement?.getAttribute('data-block-id')], [['p1'], 'p1']);
  // The block is there to see, with its words: nothing is hidden.
  assert.equal(block(app).text, WORDS);
  assert.match(app.editor.querySelector('[data-block-id=p1]').textContent, /Write a paragraph\./);
  assert.deepEqual(server.kinds(), ['read'], 'Barkpark is asked nothing');

  await write('My own words');
  assert.deepEqual([status.textContent, buttons()], ['Save your changes first, then publish.', []]);
  await app.save();
  check();
  await pause(5);
  assert.deepEqual([buttons(), app.publishFix], [[STEP], []]);
  await press(STEP);
  await press(SEND);
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'My own words');
});

test('with several left the panel goes to one at a time, and a deleted block is one less', async (t) => {
  const draft = savedDraft(WORDS);
  draft.sections[0].blocks[0].heading = 'Write a heading';
  const { app, status, buttons } = await mount(t, { draft });
  assert.match(status.textContent, /^2 blocks still have starter words\. The first says “Write a heading”\. /);
  assert.deepEqual(buttons(), ['Go to Heading “Write a heading”']);
  app.editor.focusBlock(app.publishFix[0].id);
  app.editor.deleteBlock();
  await app.save();
  assert.deepEqual([status.textContent, buttons()], [SAYS, [GO]]);
});

test('neither the methods nor the bar’s Publish request get past them, also on a page that passed its check', async (t) => {
  const { server, app, write, check } = await mount(t, { draft: savedDraft() });
  const review = await app.reviewPublish();
  await write(WORDS);
  await app.save();
  check();
  for (const run of [app.reviewPublish(), app.publish(review)]) {
    const error = await refusal(run);
    assert.deepEqual([error.reason, error.message], ['to-fix', `Nothing was published. ${SAYS}`]);
    assert.deepEqual(error.toFix, { text: SAYS, blocks: [{ id: 'p1', name: 'Paragraph “Write a paragraph”' }] });
  }
  let asked = 0;
  app.editor.addEventListener('bp-agility:publish-request', () => { asked += 1; });
  const button = app.editor.querySelector('ui-button[aria-label="Publish request"] [data-slot=button]');
  button.click();
  assert.deepEqual([asked, app.editor.isProofClean(), button.title], [0, false, SAYS]);
  assert.equal(document.getElementById(button.getAttribute('aria-describedby'))?.textContent, 'Starter words in 1 block');
  assert.deepEqual([server.sent(), server.rows.published], [[], fullPage()]);
});

test('a press on the waiting Publish request goes to the block, and the canvas leaves the answer standing', async (t) => {
  const { app } = await mount(t, { draft: savedDraft(WORDS) }), { editor } = app;
  const group = editor.querySelector('[data-slot=agility-publish]');
  mountPublishWhy({ doc: document, editor, group });
  await pause(5);
  group.querySelector('[data-slot=button]').click();
  await pause(120);
  const line = editor.querySelector('[data-slot=agility-publish-why]');
  assert.deepEqual([line.textContent, line.parentElement.hidden], [SAYS, false]);
  assert.equal(document.activeElement?.getAttribute('data-block-id'), 'p1');
  assert.deepEqual(editor.selected, ['p1']);
});

test('an app that asks the handle itself is refused too, and nothing is sent', async () => {
  const server = publisher({ draft: savedDraft(WORDS) });
  const store = /** @type {any} */ (barkparkDraft(server.options)), page = await store.load();
  const error = await refusal(store.review(page));
  assert.deepEqual([error.reason, error.message], ['to-fix', `Nothing was published. ${SAYS}`]);
  assert.deepEqual(server.kinds(), ['read'], 'Barkpark isn’t asked for a review either');
  const other = structuredClone(page);
  other.section.blocks[1].text = 'My own words';
  const saved = await store.save(other), review = await store.review(saved);
  const wrong = structuredClone(saved);
  wrong.section.blocks[1].text = WORDS;
  assert.ok((await refusal(store.publish(wrong, review))).reason);
  assert.deepEqual([server.sent(), server.rows.published], [[], fullPage()]);
});

test('a public page with starter words opens, is edited and is saved; only the next publish waits', async (t) => {
  const { server, app, status, write } = await mount(t, { published: withWords(fullPage(), WORDS), draft: null });
  assert.deepEqual([app.published, block(app).text], [true, WORDS]);
  assert.match(status.textContent, /^Readers already see this page/, 'there is nothing to publish');
  const [heading] = app.editor.section.blocks;
  assert.ok(app.editor.apply({ op: 'patch-block', id: heading.id, set: { heading: 'Another title' } }, 'Edited'));
  await app.save();
  assert.equal(server.rows.draft.sections[0].blocks[1].text, WORDS, 'the words are kept as they are');
  assert.deepEqual([app.published, app.unsaved, status.textContent], [false, false, SAYS]);
  await write('My own words');
  await app.save();
  assert.equal(app.publishBlock, 'Check the page first, then publish.');
});

test('an author’s own “0 min” is published', async (t) => {
  const draft = savedDraft();
  draft.sections[0].blocks[1] = { id: 'p1', type: 'callout', tone: 'metric', title: '0 min', text: 'Waiting time' };
  const { server, press } = await mount(t, { draft });
  await press(STEP);
  await press(SEND);
  assert.equal(server.rows.published.sections[0].blocks[1].title, '0 min');
});

test('after a reopen “Go to” leads to the block that has the words now', async (t) => {
  const { server, app, press, status, buttons } = await mount(t, { draft: savedDraft(WORDS) });
  assert.deepEqual([status.textContent, buttons()], [SAYS, [GO]]);
  const draft = savedDraft(WORDS), [section] = draft.sections;
  section.blocks[1].id = 'p9';
  for (const frame of Object.values(/** @type {any} */ (section.layout.frames))) {
    if (!frame.places?.p1) continue;
    frame.places.p9 = frame.places.p1;
    delete frame.places.p1;
  }
  server.rows.draft = { ...draft, _rev: 'd8' };
  await app.reopen();
  assert.deepEqual([status.textContent, buttons()], [SAYS, [GO]], 'the same words, in another block');
  await press(GO);
  assert.deepEqual(app.editor.selected, ['p9']);
});
