// The publish panel as an author meets it: what it says first, what it shows, and which press does what.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mountPublishPanel } from '@agility/editor';
import { fullPage, publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { savedDraft } from '../test-support/barkpark-publish.mjs';
import { ASK, document, STEP, mountPanel as mount, SEND, STOP } from '../test-support/publish-panel.mjs';

const untouched = (/** @type {any} */ server) =>
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), savedDraft()]);

test('the step before publishing says what is known, and only Publish now publishes', async (t) => {
  const { server, status, buttons, press, place, published } = await mount(t);
  assert.equal(status.textContent, 'This page is saved as a draft.');
  assert.deepEqual([buttons(), server.kinds()], [[STEP], ['read']], 'nothing is asked before a press');
  await press(STEP);
  assert.deepEqual(buttons(), [SEND, STOP]);
  assert.equal(document.activeElement, status);
  assert.equal(status.textContent, 'Readers can see a version of this page now. Your version isn’t published yet.\n\n'
    + 'To see how your version looks for readers, use Check page.');
  const button = place.querySelector(`ui-button[aria-label="${SEND}"] [data-slot=button]`);
  assert.match(place.querySelector(`#${button?.getAttribute('aria-describedby')}`)?.textContent ?? '',
    /takes the place of what readers see now\. Agility can’t undo a publish.*the whole draft, also what isn’t shown/);
  untouched(server);
  await press(SEND);
  assert.equal(status.textContent, 'Published. Readers see this page now.');
  assert.deepEqual([buttons(), server.sent().length, published()], [[], 1, 1]);
  assert.equal(document.activeElement, status);
  await pause(5);
  assert.match(status.textContent, /^Published/, 'and it stays until the page changes');
  assert.equal(place.querySelector('section')?.getAttribute('aria-labelledby'), place.querySelector('h2')?.id);
});

test('Publish request in the bar goes on to the review, and publishes nothing', async (t) => {
  const { server, app, buttons, status } = await mount(t);
  app.editor.querySelector('ui-button[aria-label="Publish request"] [data-slot=button]').click();
  for (let i = 0; i < 50 && /…$/.test(status.textContent); i += 1) await pause(5);
  assert.deepEqual([buttons(), server.sent()], [[SEND, STOP], []]);
});

test('Don’t publish, and any edit, put the review away', async (t) => {
  const { server, status, buttons, press, write, app } = await mount(t);
  await press(STEP);
  await press(STOP);
  assert.deepEqual([buttons(), document.activeElement === status], [[STEP], true]);
  await press(STEP);
  await write('More');
  assert.deepEqual(buttons(), []);
  assert.equal(status.textContent, 'Save your changes first, then publish.');
  await app.save();
  assert.equal(status.textContent, 'Check the page first, then publish.');
  assert.deepEqual([server.sent(), server.rows.published], [[], fullPage()]);
});

test('Check page comes first, and the button comes with its answer', async (t) => {
  const { status, buttons, check, app } = await mount(t, {}, false);
  assert.deepEqual([status.textContent, buttons()], ['Check the page first, then publish.', []]);
  check();
  await pause(5);
  assert.deepEqual(buttons(), [STEP]);
  app.editor.setProof(null);
  await pause(5);
  assert.deepEqual(buttons(), []);
});

test('a page that isn’t public says who will be able to read it', async (t) => {
  const { status, press, place } = await mount(t, { published: null });
  await press(STEP);
  assert.match(status.textContent, /^Readers can’t see this page now/);
  assert.match(place.textContent, /everyone who can open the site can read this page/);
});

test('a host without Check page says so in its own words', async (t) => {
  const { app } = await mount(t, {}, false), place = document.createElement('div');
  document.body.append(place);
  const panel = mountPublishPanel(app, place, { checkFirst: 'No Check page here.' });
  t.after(() => { panel.destroy(); place.remove(); });
  assert.equal(place.querySelector('[role=status]')?.textContent, 'No Check page here.');
});

test('nothing to publish, and a type without drafts, is one sentence and no button', async (t) => {
  const same = await mount(t, { draft: null });
  assert.deepEqual([same.status.textContent, same.buttons()],
    ['Readers already see this page as it is here, so there is nothing to publish.', []]);
  const live = await mount(t, { draft: null, liveEdit: true });
  await live.write('My words');
  await assert.rejects(live.app.save(), /have no drafts in Barkpark/);
  await pause(5);
  live.app.undo();
  assert.deepEqual([live.status.textContent, live.buttons()],
    ['Pages of this kind have no drafts in Barkpark, so there is nothing to publish here.', []]);
  assert.deepEqual(live.server.sent(), []);
});

test('no right, and a server without reviews: the reason and what to do instead, and no button', async (t) => {
  for (const [setup, says] of /** @type {[any, RegExp][]} */ ([[{ mayPublish: false }, /Ask someone who can publish/],
    [{ version: 'in-use' }, /too old for publishing from Agility.*draft in Barkpark\. Look it over there before you publish it,/]])) {
    const { server, status, buttons, press } = await mount(t, setup);
    await press(STEP);
    assert.match(status.textContent, says);
    assert.deepEqual([buttons(), server.sent()], [[], []]);
    untouched(server);
  }
});

test('an outdated review shows a new one, and publishes nothing by itself', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  await press(STEP);
  server.rows.published = publishedAgain();
  await press(SEND);
  assert.match(status.textContent, /^Nothing was published\. The page changed, or more than 30 minutes went by/);
  assert.match(status.textContent, /Someone else published this page after you opened it/);
  assert.deepEqual([buttons(), server.sent().length], [[SEND, STOP], 1]);
  assert.deepEqual(server.rows.published, publishedAgain());
  await press(SEND);
  assert.match(status.textContent, /^Published/);
});

test('somebody else’s draft: told to reload, and no button', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  await press(STEP);
  server.rows.draft = theirDraft();
  await press(SEND);
  assert.match(status.textContent, /^Nothing was published\. This page changed elsewhere after you opened it\. Reload/);
  assert.deepEqual(buttons(), []);
});

test('no answer: it says so, and there is a way out', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  await press(STEP);
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    await run();
    throw new TypeError('Failed to fetch');
  };
  await press(SEND);
  assert.match(status.textContent, /^It isn’t clear whether this page was published\. Nothing is sent again by itself/);
  assert.deepEqual(buttons(), ['Publish again', 'Not now']);
  await press('Not now');
  assert.match(status.textContent, /^It isn’t clear whether this page was published/);
  assert.deepEqual([buttons(), server.sent().length], [[ASK], 1]);
  await press(ASK);
  assert.equal(status.textContent, 'Published. Readers see this page now.', 'looking found out, and sent no publish');
  assert.equal(server.sent().length, 1);
});

test('no answer, and it worked: Publish again finds it, and sends nothing more', async (t) => {
  const { server, status, press } = await mount(t);
  await press(STEP);
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    await run();
    throw new TypeError('Failed to fetch');
  };
  await press(SEND);
  await press('Publish again');
  assert.match(status.textContent, /^Published/);
  assert.equal(server.sent().length, 1);
});

test('a rule of Barkpark’s is named, with a way to the block', async (t) => {
  const findings = [{ code: 'string_too_long', path: '/sections/0/blocks/1/text', params: { max: 5 } }];
  const { server, status, buttons, press } = await mount(t, { findings });
  await press(STEP);
  await press(SEND);
  assert.match(status.textContent, /^Nothing was published\. Barkpark can’t publish this page yet/);
  assert.deepEqual(buttons(), ['Go to Paragraph “New words”']);
  untouched(server);
});

test('Barkpark is away: it says so, and trying again is a press', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  server.hooks.answer = () => new Response('', { status: 503 });
  await press(STEP);
  assert.match(status.textContent, /^Nothing was published\. Barkpark had a problem/);
  assert.deepEqual(buttons(), [STEP]);
  server.hooks.answer = null;
  await press(STEP);
  assert.deepEqual(buttons(), [SEND, STOP]);
});

test('words of the page are text, never markup', async (t) => {
  const words = '<img src=x onerror=alert(1)>', findings = [{ code: 'x', path: '/sections/0/blocks/1/text' }];
  const { press, buttons, place } = await mount(t, { draft: savedDraft(words), findings });
  await press(STEP);
  await press(SEND);
  assert.match(buttons()[0], /^Go to Paragraph “<img src=x/);
  assert.equal(place.querySelector('img'), null);
});
