// Publishing in the Paper example: its page, script and server, over a Barkpark that can publish.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { publishRoutes, publishWrite } from '@agility/editor/barkpark';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { CODE, KEY, publisher, savedDraft } from '../test-support/barkpark-publish.mjs';
import { paper } from '../test-support/paper-app.mjs';

const settings = { origin: 'http://127.0.0.1:4174', workspace: 'w', project: 'p', dataset: 'test', id: 'story' };
/** @param {any} t @param {Parameters<typeof publisher>[0]} [setup] */
async function open(t, setup) {
  const server = publisher(setup);
  const app = await paper(t, /** @type {any} */ ({ options: server.options, page: { sections: [] } }));
  const panel = app.get('[data-slot=agility-publish-panel]'), said = panel.querySelector('[role=status]');
  const check = async () => { app.editor.setProof({ status: 'pass', rev: app.editor.rev }); await pause(5); };
  const press = async (/** @type {string} */ label) => {
    panel.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
    for (let i = 0; i < 50 && /…$/.test(said.textContent); i += 1) await pause(5);
  };
  return { server, ...app, said, check, press };
}

test('Paper: write, wait for the save, look, publish; the next change is a new draft', async (t) => {
  const { server, state, write, said, check, press, status } = await open(t);
  write('My words');
  assert.equal(said.textContent, 'Save your changes first, then publish.');
  await state('saved');
  assert.equal(said.textContent,
    'This example has no Check page, so it can’t publish yet. What you last saved is in Barkpark.');
  await check();
  await press('Publish…');
  await press('Publish now');
  assert.equal(said.textContent, 'Published. Readers see this page now.');
  assert.equal(status.textContent, 'Published page · Published');
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'My words');
  assert.equal(server.rows.draft, null);
  write('More words');
  await state('saved');
  assert.match(status.textContent, /^Barkpark draft · Saved/);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'More words');
  assert.equal(server.sent().length, 1, 'an autosave never publishes');
});

test('Paper: words written while the page is being published are saved after it', async (t) => {
  const { server, state, write, check, press, status } = await open(t);
  await check();
  await press('Publish…');
  server.hooks.before = async (/** @type {any} */ call) => {
    if (call.kind !== 'publish') return;
    server.hooks.before = null;
    write('Meanwhile');
    await pause(400);
  };
  await press('Publish now');
  if (status.dataset.state !== 'saved') await state('saved');
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Meanwhile');
});

test('Paper: Ask Barkpark finds out that the page is public, and the line at the top says so', async (t) => {
  const { server, said, check, press, status } = await open(t);
  await check();
  await press('Publish…');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    await run();
    throw new TypeError('Failed to fetch');
  };
  await press('Publish now');
  await press('Not now');
  await press('Ask Barkpark');
  assert.deepEqual([said.textContent, status.textContent],
    ['Published. Readers see this page now.', 'Published page · Published']);
});

test('Paper: a Reopen that fails has found out that the page is public, and both lines say so', async (t) => {
  const { server, get, said, check, press, status } = await open(t);
  await check();
  await press('Publish…');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind === 'rows') return run();
    if (call.kind === 'publish') await run();
    throw new TypeError('Failed to fetch');
  };
  await press('Publish now');
  await press('Not now');
  get('#reopen').click();
  for (let i = 0; i < 100 && !/Could not reopen/.test(status.textContent); i += 1) await pause(5);
  assert.match(status.textContent, /^Published page · Could not reopen the page\. Nothing was changed\./);
  assert.equal(said.textContent, 'Published. Readers see this page now.');
});

test('Paper: Reopen brings a draft written in another tab, and the panel is about that draft', async (t) => {
  const { server, get, said, status } = await open(t, { draft: null });
  assert.match(said.textContent, /^Readers already see this page/);
  server.rows.draft = savedDraft('Written in another tab');
  get('#reopen').click();
  for (let i = 0; i < 100 && !/Reopened/.test(status.textContent); i += 1) await pause(5);
  assert.deepEqual([status.textContent, said.textContent], ['Barkpark draft · Reopened',
    'This example has no Check page, so it can’t publish yet. What you last saved is in Barkpark.']);
});

test('Paper: its server lets a publish through only for this page and with a review', async (t) => {
  const { server } = await open(t);
  const routes = publishRoutes(settings), good = publishWrite(routes, routes.publishUrl, 'd1', 'made-up');
  const change = (/** @type {any} */ more) => {
    const body = JSON.parse(good);
    Object.assign(body.mutations[0].publish, more);
    return JSON.stringify(body);
  };
  const patch = { patch: { id: 'story', ifRevisionID: 'p1', set: { values: {} } } };
  const send = (/** @type {string} */ url, /** @type {string} */ body) => fetch(url, { method: 'POST', body,
    headers: { authorization: 'Bearer paper' } }).then(({ status }) => status);
  const before = server.log.length;
  for (const body of [change({ id: 'other' }), change({ id: 'drafts.story' }), change({ ifRevisionID: undefined }),
    change({ publishApproval: undefined }), change({ publishApproval: { confirm: true } }),
    change({ publishApproval: { review: 'made-up' } }), '{}', 'x',
    JSON.stringify({ mutations: [...JSON.parse(good).mutations, patch] }),
    JSON.stringify({ mutations: [{ ...JSON.parse(good).mutations[0], ...patch }] })]) {
    assert.equal(await send(routes.publishUrl, body), 400, body);
  }
  assert.equal(await send(routes.reviewUrl, JSON.stringify({ id: 'other', type: 'page' })), 400);
  assert.equal(server.log.length, before, 'none of them was passed on');
  assert.equal(await send(routes.publishUrl, good), 409, 'a made-up review is refused by Barkpark');
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), savedDraft()]);
});

test('Paper: the key and the review code never reach the page', async (t) => {
  const { check, press } = await open(t);
  await check();
  await press('Publish…');
  assert.doesNotMatch(document.documentElement.outerHTML, new RegExp(`${KEY}|${CODE}`));
});
