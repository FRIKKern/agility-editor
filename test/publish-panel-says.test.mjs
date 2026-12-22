// What the publish panel says about the page: changes without numbers or settings, and the truth about what is public
// when the author has written on.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { savedDraft } from '../test-support/barkpark-publish.mjs';
import { document, LOOK, mountPanel as mount, SEND } from '../test-support/publish-panel.mjs';

test('moving a block and filling one from a field are said in plain words, never in numbers or settings', async (t) => {
  const draft = savedDraft(fullPage().sections[0].blocks[1].text), fields = [{ name: 'h', title: 'Headline',
    type: 'string' }];
  draft.sections[0].layout.frames.wide.places.p1.area = [9, 2, 11, 12];
  Object.assign(draft, { fields, values: { h: 'From the field' } });
  draft.sections[0].blocks[0].binding = { field: 'h', mode: 'text' };
  const { press, items, status } = await mount(t, { draft });
  await press(LOOK);
  const shown = items().join('\n');
  assert.match(status.textContent, /^Readers will see 2 changes/);
  assert.match(shown, /^Changed · Heading “From the field”Readers see nowWelcomeAfter you publishFrom the field\n/);
  assert.match(shown, /Changed · Paragraph “Start with[^”]*”It has a new place or size on wide screens\.$/);
  assert.doesNotMatch(shown, /token|frames|area|\bcols|mode|wide ·|\b1[12]\b/);
});

/** Holds the next publish until `go`. @param {any} server */
function hold(server) {
  /** @type {any} */ let go;
  const held = new Promise((done) => { go = done; });
  server.hooks.before = async (/** @type {any} */ call) => { if (call.kind === 'publish') await held; };
  return () => { server.hooks.before = null; go(); };
}
const OLDER = /^The version you looked at is published\. What you have written since isn’t\./;

test('written on during the publish: it says that only the version that was looked at is public', async (t) => {
  const { server, app, status, press, write, buttons, published } = await mount(t);
  await press(LOOK);
  const go = hold(server), pressed = press(SEND);
  await write('Written meanwhile');
  assert.equal(status.textContent, 'Publishing…');
  go();
  await pressed;
  assert.match(status.textContent, OLDER);
  assert.deepEqual([buttons(), published(), app.unsaved], [[], 1, true]);
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
  await app.save();
  assert.equal(status.textContent, 'Check the page first, then publish.', 'and then what comes next');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Written meanwhile');
});

test('a change taken back during the publish leaves nothing unpublished', async (t) => {
  const { server, app, status, press, write } = await mount(t);
  await press(LOOK);
  const go = hold(server), pressed = press(SEND);
  await write('Written meanwhile');
  app.undo();
  go();
  await pressed;
  assert.match(status.textContent, /^Published\. Readers see this page now/);
});

test('words in an open box stop a publish, and written during one they stay in the box', async (t) => {
  const { server, app, status, press, buttons } = await mount(t);
  const type = (/** @type {string} */ words) => {
    const box = app.editor.parentElement.querySelector('textarea[aria-label="Paragraph text"]');
    box.value = words;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return box;
  };
  const click = (/** @type {string} */ label) =>
    app.editor.parentElement.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  app.editor.select(['p1']);
  click('Edit paragraph');
  await pause(5);
  app.editor.setProof({ status: 'pass', rev: app.editor.rev });
  await assert.rejects(app.reviewPublish(), /Apply or cancel the paragraph edit first/);
  type('In the box');
  await pause(5);
  assert.deepEqual([status.textContent, buttons()], ['Save your changes first, then publish.', []]);
  await assert.rejects(app.reviewPublish(), { reason: 'unsaved' });
  click('Cancel paragraph');
  await pause(5);
  app.editor.setProof({ status: 'pass', rev: app.editor.rev });
  await pause(5);
  await press(LOOK);
  const go = hold(server), pressed = press(SEND);
  app.editor.select(['p1']);
  click('Edit paragraph');
  const box = type('Still in the box');
  go();
  await pressed;
  assert.match(status.textContent, OLDER);
  assert.ok(box.isConnected && box.value === 'Still in the box', 'the answer leaves the box alone');
  assert.equal(app.unsaved, true);
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
});

test('a long text has its own box, which the keyboard reaches', async (t) => {
  const { press, place } = await mount(t, { draft: savedDraft('A long walk along the harbour. '.repeat(40)) });
  await press(LOOK);
  const [box, ...more] = place.querySelectorAll('dd > [tabindex="0"]');
  assert.equal(more.length, 0, 'a short one has none');
  assert.match(box.getAttribute('aria-label') ?? '', /^After you publish: Paragraph/);
});

test('a page that can’t be edited now can’t be published from here', async (t) => {
  const { app, status, buttons, server } = await mount(t);
  app.editor.readOnly = true;
  await pause(5);
  assert.deepEqual([status.textContent, buttons()],
    ['This page can’t be edited now, so it can’t be published from here either.', []]);
  await assert.rejects(app.reviewPublish(), /can’t be edited now.*Nothing was published/);
  assert.deepEqual(server.kinds(), ['read']);
});

/** The publish on its way is lost, after it worked or before it arrived. @param {any} server @param {boolean} worked */
function lose(server, worked) {
  /** @type {any} */ let go;
  const held = new Promise((done) => { go = done; });
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    await held;
    if (worked) await run();
    throw new TypeError('Failed to fetch');
  };
  return go;
}
for (const worked of [true, false]) {
  test(`written on, and no answer (it ${worked ? 'worked' : 'didn’t arrive'}): Barkpark is asked before a word is said`,
    async (t) => {
      const { server, app, status, press, write } = await mount(t);
      await press(LOOK);
      const go = lose(server, worked), pressed = press(SEND);
      await write('Written meanwhile');
      go();
      await pressed;
      assert.match(status.textContent, /may or may not be published/);
      const before = server.log.length, said = [];
      const watch = new MutationObserver(() => said.push([status.textContent, server.log.length]));
      watch.observe(status, { childList: true, characterData: true, subtree: true });
      await press('Publish again');
      await pause(5);
      watch.disconnect();
      assert.equal(server.kinds()[before], 'rows');
      for (const [words, asked] of said) {
        if (/nothing was published/i.test(words)) assert.ok(asked > before && !worked, words);
      }
      assert.match(status.textContent, worked ? OLDER
        : /^Save your changes first, then publish\. Nothing was published/);
      assert.equal(server.sent().length, 1);
      assert.equal(app.editor.section.blocks[1].text, 'Written meanwhile');
    });
  test(`written on, no answer (it ${worked ? 'worked' : 'didn’t arrive'}), and then another edit: still not known`,
    async (t) => {
      const { server, app, status, press, write } = await mount(t);
      await press(LOOK);
      const go = lose(server, worked), pressed = press(SEND);
      go();
      await pressed;
      await write('More');
      assert.equal(status.textContent,
        'It isn’t clear whether this page was published. Save your changes first, then publish.');
      const error = await app.reviewPublish().catch((/** @type {any} */ reason) => reason);
      assert.match(error.message, worked ? /^The version you looked at is published\. Save what/
        : /^Save your changes first, then publish\. Nothing was published/);
      assert.equal(app.publishUnconfirmed, !worked);
    });
}

test('a refused publish leaves the caret in an open box, and says what is true', async (t) => {
  for (const [change, says] of /** @type {[(server: any) => void, RegExp][]} */ ([
    [server => { server.rows.published = { ...server.rows.published, _rev: 'p9', title: 'Theirs' }; },
      /^Nothing was published\. The page changed, or you waited.*Save what you have written since/s],
    [server => { server.state.mayPublish = false; }, /you can’t publish this page, so nothing was published/],
    [server => { server.state.findings = [{ code: 'x' }]; }, /can’t publish this page yet/],
  ])) {
    const { server, app, status, press } = await mount(t);
    await press(LOOK);
    const go = hold(server), pressed = press(SEND);
    app.editor.select(['p1']);
    app.editor.parentElement.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
    const box = app.editor.parentElement.querySelector('textarea[aria-label="Paragraph text"]');
    box.focus();
    box.value = 'In the box';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    let left = 0;
    box.addEventListener('blur', () => { left += 1; });
    change(server);
    go();
    await pressed;
    await pause(10);
    assert.match(status.textContent, says);
    assert.doesNotMatch(status.textContent, /Your draft is saved/);
    assert.deepEqual([document.activeElement === box, left, box.value], [true, 0, 'In the box']);
    assert.equal(server.kinds().filter((kind) => kind === 'review').length, 1, 'no new review is asked for meanwhile');
  }
});

test('an outdated review shows a new one without taking focus from where the author is', async (t) => {
  const { server, app, status, press, buttons } = await mount(t);
  await press(LOOK);
  const go = hold(server), pressed = press(SEND);
  const elsewhere = document.createElement('button');
  app.editor.after(elsewhere);
  elsewhere.focus();
  server.rows.published = { ...server.rows.published, _rev: 'p9' };
  go();
  await pressed;
  for (let i = 0; i < 50 && !buttons().includes(SEND); i += 1) await pause(5);
  assert.match(status.textContent, /^Nothing was published\. The page changed/);
  assert.equal(document.activeElement, elsewhere);
});
