// An app that embeds the editor with the publish panel: one place says whether the page can be published, and it says
// what is true after somebody else has published.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mountAgilityEditor, mountPublishPanel } from '@agility/editor';
import { publisher } from '../test-support/barkpark-publish.mjs';
import { publishedAgain } from '../test-support/barkpark-rows.mjs';
import { document, mountPanel as mount, SEND, STEP } from '../test-support/publish-panel.mjs';

const NOTHING = 'Readers already see this page as it is here, so there is nothing to publish.';
const group = (/** @type {any} */ app) => app.editor.querySelector('[data-slot=agility-publish]');
const button = (/** @type {any} */ app) => group(app).querySelector('[data-slot=button]');

test('after somebody else’s newer published page is opened, the panel no longer says that the author published',
  async (t) => {
    const { server, app, status, press, published } = await mount(t);
    await press(STEP);
    await press(SEND);
    assert.equal(status.textContent, 'Published. Readers see this page now.');
    await app.reopen();
    assert.equal(status.textContent, 'Published. Readers see this page now.', 'the same version is still theirs');
    server.rows.published = publishedAgain();
    await app.reopen();
    assert.deepEqual([app.published, app.publishLanded, status.textContent], [true, false, NOTHING]);
    assert.equal(published(), 1);
  });

test('on a phone the bar of an embedded editor is as narrow as on Agility’s own page', async (t) => {
  const { app } = await mount(t);
  const bar = app.editor.querySelector('[data-slot=agility-bar]');
  // From 600 px on each is what it was. jsdom works no widths out, so the browser test measures the row.
  const narrow = /^clamp\(var\(--ui-spacing, 0?\.25rem\), \(100vw - 599px\) ?\* ?1000, /;
  assert.match(bar.style.columnGap, narrow);
  const parts = [...bar.querySelectorAll('[aria-label="Screen size"] [value], ui-toolbar [data-slot=button]')];
  assert.deepEqual(parts.map((node) => node.textContent), ['Wide', 'Compact', 'Undo', 'Redo']);
  for (const node of parts) assert.match(node.style.paddingInline, narrow, node.textContent);
});

const inBar = (/** @type {any} */ app) => !group(app).hidden && group(app).style.display !== 'none';

test('while the panel is there it alone says whether the page can be published; taken away, the bar does again',
  async (t) => {
    const { app, place, status, buttons, check } = await mount(t, {}, false);
    assert.equal(inBar(app), false, 'no second button, and no second reason');
    assert.deepEqual([status.textContent, buttons()], ['Check the page first, then publish.', []]);
    // The panel still follows Check page, which has no event of its own.
    check();
    await pause(5);
    assert.deepEqual([inBar(app), buttons()], [false, [STEP]]);
    // An app may put a new panel in before it takes the old one away.
    const second = mountPublishPanel(app, place);
    second.destroy();
    assert.equal(inBar(app), false, 'one is still there');
  });

test('the bar’s Publish request comes back with the look it had, and asks the app as before', async (t) => {
  const server = publisher(), host = document.body.appendChild(document.createElement('div'));
  const app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: server.options }));
  t.after(() => { app.destroy(); host.remove(); });
  const before = group(app).style.cssText, place = host.appendChild(document.createElement('div'));
  let asked = 0;
  app.editor.addEventListener('bp-agility:publish-request', () => { asked += 1; });
  app.editor.setProof({ status: 'pass', rev: app.editor.rev });
  assert.equal(inBar(app), true, 'without the panel it is as before');
  button(app).click();
  assert.equal(asked, 1);
  const panel = mountPublishPanel(app, place);
  assert.equal(inBar(app), false);
  // An app may take the panel's place away first, and call twice.
  place.remove();
  panel.destroy();
  panel.destroy();
  assert.deepEqual([inBar(app), group(app).style.cssText], [true, before]);
  button(app).click();
  assert.deepEqual([asked, server.kinds()], [2, ['read']], 'and nothing of the panel listens any more');
});

test('focus on the bar’s Publish request goes to what the panel says', async (t) => {
  const server = publisher(), host = document.body.appendChild(document.createElement('div'));
  const app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: server.options }));
  t.after(() => { app.destroy(); host.remove(); });
  button(app).tabIndex = 0;
  button(app).focus();
  assert.equal(document.activeElement, button(app));
  const place = host.appendChild(document.createElement('div')), panel = mountPublishPanel(app, place);
  assert.equal(document.activeElement?.textContent, 'Check the page first, then publish.');
  assert.ok(place.contains(document.activeElement));
  panel.destroy();
  // Elsewhere it stays where the author is.
  const field = host.appendChild(document.createElement('input'));
  field.focus();
  mountPublishPanel(app, place);
  assert.ok(document.activeElement === field);
});
