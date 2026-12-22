// What is known about the last publish. "Nothing was published." is said only when that is known. After a publish
// without an answer it isn't, until Barkpark has the page, or a newer one of the author's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { document, mountPanel, STEP, SEND } from '../test-support/publish-panel.mjs';

const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), error => error);
const CLAIM = /nothing (?:was|is) published/i, UNSURE = /isn’t clear whether/;

/** An app whose publish was sent and never answered. @param {any} t @param {'worked' | 'never' | 'late'} fate */
async function lost(t, fate) {
  const it = await mountPanel(t), { server, app, press } = it;
  /** @type {any} */ let arrive = async () => {};
  await press(STEP);
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    if (fate === 'worked') await run();
    if (fate === 'late') arrive = run;
    throw new TypeError('Failed to fetch');
  };
  await press(SEND);
  assert.equal(app.publishUnconfirmed, true);
  return { ...it, arrive: () => arrive() };
}
/** Every sentence the panel and the methods give now, and after one more edit. */
async function sentences(/** @type {any} */ { app, status, write }) {
  const all = [status.textContent, app.publishBlock, (await refusal(app.reviewPublish())).message, status.textContent];
  await write(`Words ${all.length}`);
  await pause(5);
  return [...all, status.textContent, (await refusal(app.reviewPublish())).message, status.textContent];
}

for (const [who, change] of /** @type {[string, (server: any) => void][]} */ ([
  ['published another version', (server) => { server.rows.published = publishedAgain(); }],
  ['changed the draft', (server) => { server.rows.draft = theirDraft(); }],
])) {
  test(`A: no answer, and then somebody else ${who}: it is never known, whatever the author does next`, async (t) => {
    const it = await lost(t, 'never'), { server, app, press, status } = it;
    change(server);
    await press('Publish again');
    assert.match(status.textContent, UNSURE);
    for (const words of await sentences(it)) assert.doesNotMatch(words, CLAIM);
    assert.equal(app.publishUnconfirmed, true);
    assert.match(status.textContent, UNSURE);
    assert.match(status.textContent, /Reload the page/, 'and what to do first');
    app.editor.setProof(null);
    app.editor.readOnly = true;
    await pause(5);
    assert.match(status.textContent, UNSURE);
    assert.doesNotMatch((await refusal(app.reviewPublish())).message, CLAIM);
    assert.equal(server.sent().length, 1);
  });
}

for (const [what, block] of /** @type {[string, (it: any) => void][]} */ ([
  ['the paragraph form is open', ({ app }) => {
    app.editor.select(['p1']);
    app.editor.parentElement.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  }],
  ['the page can’t be edited', ({ app }) => { app.editor.readOnly = true; }],
  ['the check is gone', ({ app }) => { app.editor.setProof(null); }],
])) {
  test(`B: no answer, it worked, and ${what}: the author is told that it is published`, async (t) => {
    const it = await lost(t, 'worked'), { app, server } = it;
    block(it);
    const { message, reason } = await refusal(app.reviewPublish());
    assert.doesNotMatch(message, CLAIM);
    assert.equal(reason, 'nothing');
    assert.match(message, /Readers already see this page/);
    assert.deepEqual([app.publishUnconfirmed, app.published, server.sent().length], [false, true, 1]);
  });
}

test('C: no answer, and it hasn’t come yet: written on, nobody says that nothing was published', async (t) => {
  const it = await lost(t, 'late'), { app, server, status, write, arrive } = it;
  await write('Written meanwhile');
  assert.match(status.textContent, UNSURE);
  assert.match(status.textContent, /Save your changes first/, 'and what to do first');
  for (const words of await sentences(it)) assert.doesNotMatch(words, CLAIM);
  assert.equal(app.publishUnconfirmed, true);
  await arrive();
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words', 'and then it came after all');
  assert.match((await refusal(app.reviewPublish())).message, /^Your last publish went through\. Save your changes/);
  assert.equal(app.publishUnconfirmed, false);
  assert.equal(server.sent().length, 1);
});

test('a refusal after a publish without an answer says nothing about the first one', async (t) => {
  const { server, status, press } = await lost(t, 'late');
  server.state.mayPublish = false;
  await press('Publish again');
  assert.equal(server.sent().length, 2);
  assert.doesNotMatch(status.textContent, CLAIM);
  assert.match(status.textContent, UNSURE);
  assert.match(status.textContent, /you can’t publish this page/);
});

test('once a newer version is saved, the older publish can’t arrive any more, and that is known', async (t) => {
  const { server, app, status, write, arrive } = await lost(t, 'late');
  await write('Newer');
  await app.save();
  assert.equal((await arrive()).ok, false);
  assert.equal(app.publishUnconfirmed, false);
  assert.match((await refusal(app.reviewPublish())).message, /^Nothing was published\. Check the page first/);
  assert.doesNotMatch(status.textContent, UNSURE);
  assert.equal(server.rows.published.sections[0].blocks[1].text === 'New words', false);
});

test('no answer, somebody else published, and the page is loaded again: it can be published', async (t) => {
  const { server, app, status, press } = await lost(t, 'never');
  server.rows.published = publishedAgain();
  await press('Publish again');
  assert.match(status.textContent, /^It isn’t clear whether this page was published\. Reload the page/);
  await app.reopen();
  app.editor.setProof({ status: 'pass', rev: app.editor.rev, laws: [] });
  await pause(5);
  assert.equal(app.publishUnconfirmed, false);
  await press(STEP);
  await press(SEND);
  assert.match(status.textContent, /^Published\./);
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
});
