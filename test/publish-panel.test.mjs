// The publish panel as an author meets it: what it says first, what it shows, and which press does what.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor, mountPublishPanel } from '@agility/editor';
import { fullPage, publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { publisher, savedDraft } from '../test-support/barkpark-publish.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });

/** @param {any} t @param {Parameters<typeof publisher>[0]} [setup] @param {boolean} [checked] */
async function mount(t, setup, checked = true) {
  const server = publisher(setup), host = document.createElement('div'), place = document.createElement('div');
  document.body.append(host, place);
  const app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: server.options }));
  const check = () => app.editor.setProof({ status: 'pass', rev: app.editor.rev });
  if (checked) check();
  let published = 0;
  const panel = mountPublishPanel(app, place, { onPublished: () => { published += 1; } });
  t.after(() => { panel.destroy(); app.destroy(); host.remove(); place.remove(); });
  const status = /** @type {any} */ (place.querySelector('[role=status]'));
  const buttons = () => [...place.querySelectorAll('ui-button')].filter((button) => !button.closest('[hidden]'))
    .map((button) => button.getAttribute('aria-label'));
  const press = async (/** @type {string} */ label) => {
    const button = place.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
    assert.ok(button && !button.closest('[hidden]') && !button.closest('[disabled]'), label);
    button.click();
    for (let i = 0; i < 50 && /…$/.test(status.textContent); i += 1) await pause(5);
  };
  const write = async (/** @type {string} */ text) => {
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  };
  const items = () => [...place.querySelectorAll('li')].map((item) => item.textContent);
  return { server, app, place, status, buttons, press, write, check, items, published: () => published };
}
const LOOK = 'See what changes', SEND = 'Publish now', STOP = 'Don’t publish';
const untouched = (/** @type {any} */ server) =>
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), savedDraft()]);

test('looking shows the change with its words before and after; only Publish now publishes', async (t) => {
  const { server, status, buttons, press, items, place, published } = await mount(t);
  assert.match(status.textContent, /changes that readers don’t see yet/);
  assert.deepEqual([buttons(), server.kinds()], [[LOOK], ['read']], 'nothing is asked before a press');
  await press(LOOK);
  assert.deepEqual(buttons(), [SEND, STOP]);
  assert.equal(document.activeElement, status);
  assert.equal(status.textContent, 'Readers will see 1 change. Nothing is published yet.');
  assert.deepEqual(items(), ['Changed · Paragraph “New words”: the text'
    + `Readers see now${fullPage().sections[0].blocks[1].text}After you publishNew words`]);
  const button = place.querySelector(`ui-button[aria-label="${SEND}"] [data-slot=button]`);
  assert.match(place.querySelector(`#${button?.getAttribute('aria-describedby')}`)?.textContent ?? '',
    /takes the place of what readers see now\. Agility can’t undo a publish/);
  untouched(server);
  await press(SEND);
  assert.equal(status.textContent, 'Published. Readers see this page now.');
  assert.deepEqual([buttons(), items(), server.sent().length, published()], [[], [], 1, 1]);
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
  const { server, status, buttons, press, write, items, app } = await mount(t);
  await press(LOOK);
  await press(STOP);
  assert.deepEqual([buttons(), items(), document.activeElement === status], [[LOOK], [], true]);
  await press(LOOK);
  await write('More');
  assert.deepEqual([buttons(), items()], [[], []]);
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
  assert.deepEqual(buttons(), [LOOK]);
  app.editor.setProof(null);
  await pause(5);
  assert.deepEqual(buttons(), []);
});

test('a page that isn’t public says who will be able to read it', async (t) => {
  const { status, press, place } = await mount(t, { published: null });
  await press(LOOK);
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
    [{ version: 'in-use' }, /Publish the page in Barkpark instead/]])) {
    const { server, status, buttons, press } = await mount(t, setup);
    await press(LOOK);
    assert.match(status.textContent, says);
    assert.deepEqual([buttons(), server.sent()], [[], []]);
    untouched(server);
  }
});

test('an outdated review shows a new one, and publishes nothing by itself', async (t) => {
  const { server, status, buttons, press, items } = await mount(t);
  await press(LOOK);
  server.rows.published = publishedAgain();
  await press(SEND);
  assert.match(status.textContent, /^Nothing was published\. The page changed, or you waited more than 30 minutes/);
  assert.match(status.textContent, /Someone else published this page after you opened it/);
  assert.match(items()[0], /Readers see nowPublished againAfter you publishNew words$/);
  assert.deepEqual([buttons(), server.sent().length], [[SEND, STOP], 1]);
  assert.deepEqual(server.rows.published, publishedAgain());
  await press(SEND);
  assert.match(status.textContent, /^Published/);
});

test('somebody else’s draft: told to reload, and no button', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  await press(LOOK);
  server.rows.draft = theirDraft();
  await press(SEND);
  assert.match(status.textContent, /^This page changed elsewhere after you opened it, so nothing was published/);
  assert.deepEqual(buttons(), []);
});

test('no answer: it says so, and Publish again asks first', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  await press(LOOK);
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    await run();
    throw new TypeError('Failed to fetch');
  };
  await press(SEND);
  assert.match(status.textContent, /may or may not be published/);
  assert.deepEqual(buttons(), ['Publish again']);
  await press('Publish again');
  assert.match(status.textContent, /^Published/);
  assert.equal(server.sent().length, 1);
});

test('a rule of Barkpark’s is named, with a way to the block', async (t) => {
  const findings = [{ code: 'string_too_long', path: '/sections/0/blocks/1/text', params: { max: 5 } }];
  const { server, status, buttons, press } = await mount(t, { findings });
  await press(LOOK);
  await press(SEND);
  assert.match(status.textContent, /^Barkpark can’t publish this page yet/);
  assert.deepEqual(buttons(), ['Go to Paragraph “New words”']);
  untouched(server);
});

test('Barkpark is away: it says so, and trying again is a press', async (t) => {
  const { server, status, buttons, press } = await mount(t);
  server.hooks.answer = () => new Response('', { status: 503 });
  await press(LOOK);
  assert.match(status.textContent, /Barkpark had a problem.*Nothing was published/s);
  assert.deepEqual(buttons(), [LOOK]);
  server.hooks.answer = null;
  await press(LOOK);
  assert.deepEqual(buttons(), [SEND, STOP]);
});

test('words of the page are text, never markup', async (t) => {
  const { press, items, place } = await mount(t, { draft: savedDraft('<img src=x onerror=alert(1)>') });
  await press(LOOK);
  assert.match(items()[0], /After you publish<img src=x/);
  assert.equal(place.querySelector('img'), null);
});
