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
