// A save the server refuses because the page changed in another tab: the save status says so plainly, Publish request
// waits for Load, Copy my edit puts the unsaved words on the clipboard and keeps focus, a Load that can't reach the
// server keeps the page and says why, Cancel loads nothing, and Load replaces the page and focuses its first block.
// The refused save takes focus to its line with Load and Copy whole in the window, also at 390 with 200 % text, and
// Proof and Reset wait for Load too. An Undo reset refused the same way says why and offers Load, which asks only for
// the page from before Reset. A Redo of Reset after another tab saved offers Load too, and that asks nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openConflictTab as open } from '../test-support/conflict-tab.mjs';
import { openMore, resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

const CONFLICT = 'This page changed somewhere else, so your last edit wasn’t saved.';
const HELD = 'Load the newer version first';
const WRAP = '[data-slot=agility-conflict]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const LOAD = '#load-newer [data-slot=button]';
const COPY = '#copy-edit [data-slot=button]';
const CONFIRM = 'ui-dialog-close[value=load] button';
const REDO = 'bp-agility ui-button[aria-label=Redo] [data-slot=button]';
/** @type {[number, string, number][]} */
const RUNS = [[390, 'dark', 32], [1440, 'light', 16]];
/** Each selector's box is whole in the window. @param {string[]} selectors */
const whole = (selectors) => `${JSON.stringify(selectors)}.every((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; })`;

for (const [width, scheme, px] of RUNS) {
  test(`a save refused for a newer version offers Copy my edit and Load at ${width} in ${scheme}, ${px} px text`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, click, key, wait, shot, status, note, focusIn, draft, enter, elsewhere } =
      await open(t, width, scheme, px);
    // This tab's edit, made far down the page, is then refused for the newer version.
    await elsewhere();
    await evaluate('scrollTo(0, document.documentElement.scrollHeight)');
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed here' } })`),
      true);
    await wait(`editor.hasAttribute('draft-unsaved') && !editor.readOnly`);
    await wait(`document.activeElement?.id === 'draft-error' && ${whole(['#draft-error', LOAD, COPY])}`);
    await shot('01-conflict');
    assert.equal(await status(), CONFLICT);
    assert.equal(await evaluate("document.getElementById('proof-summary').textContent"),
      `${HELD}, then run Check page.`);
    assert.equal(await evaluate(`document.querySelector('${WRAP}').hidden`), false);
    assert.equal(await evaluate("document.getElementById('retry-save').hidden"), true);
    assert.equal(await evaluate(`document.querySelector('${PUBLISH}').title`), HELD);
    assert.equal(await evaluate(`document.querySelector('${PUBLISH}').getAttribute('aria-disabled')`), 'true');
    assert.equal(await evaluate("document.querySelector('#check').hasAttribute('disabled')"), true);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('${WRAP} [data-slot=button]')].map((b) => {
      const r = b.getBoundingClientRect();
      return [b.textContent, r.height >= 24, r.left >= 0 && r.right <= innerWidth];
    })`), [['Load the newer version', true, true], ['Copy my edit', true, true]]);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');

    // Reset waits too, with its reason under it: it would drop the newer version, and Undo reset write over it.
    await evaluate("document.getElementById('more').scrollIntoView({ block: 'center' })");
    await openMore(evaluate, click);
    assert.deepEqual(await evaluate(`[document.querySelector('#reset').hasAttribute('disabled'),
      document.querySelector('#reset button').title, document.querySelector('#reset-held').textContent]`),
    [true, HELD, HELD]);
    await shot('01b-reset-held');
    await click('#reset button');
    await pause(300);
    assert.equal(await evaluate("document.querySelector('#reset-dialog [data-slot=dialog-content]').hidden"), true);
    await key('Escape');
    assert.equal((await draft()).section.blocks[0].heading, 'Saved in another tab');

    // Copy my edit, by keys: the unsaved heading's words, "Copied.", and focus stays on the button.
    await evaluate(`document.querySelector('${COPY}').focus()`);
    await enter();
    await wait(`document.querySelector('${WRAP} [role=status]').textContent !== ''`);
    assert.equal(await note(), 'Copied.');
    assert.equal(await focusIn(COPY), true);
    assert.equal(await evaluate('navigator.clipboard.readText()'), 'Typed here');
    await shot('02-copied');

    // A Load that can't reach the server keeps the page and the conflict, says why, and focus stays on Load.
    await evaluate(`(() => {
      const send = window.fetch;
      window.fetch = async (path, init) => {
        if (path !== '/api/draft' || init) return send(path, init);
        window.fetch = send;
        throw new TypeError('Failed to fetch');
      };
    })()`);
    await click(LOAD);
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    assert.match(await evaluate("document.querySelector('ui-dialog-content:not([hidden])').textContent"),
      /Load the newer version\?.*Your unsaved edit will be lost\. Press Copy my edit first to keep its words\./s);
    await shot('03-confirm');
    await click(CONFIRM);
    await wait(`/^Could not load the newer version/.test(document.getElementById('draft-error').textContent)`);
    assert.match(await status(), /The page is unchanged\. Couldn’t reach the editor’s server\./);
    await wait(`document.activeElement === document.querySelector('${LOAD}')`);
    assert.equal(await evaluate("editor.section.blocks[0].heading"), 'Typed here');
    await shot('04-load-failed');

    // Esc closes the confirm with nothing loaded, and focus goes back to Load.
    await enter();
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    await key('Escape');
    await wait(`!document.querySelector('ui-dialog-content:not([hidden])')
      && document.activeElement === document.querySelector('${LOAD}')`);
    assert.equal(await evaluate('editor.section.blocks[0].heading'), 'Typed here', 'nothing loaded');

    // Load: the server's newer page, focus on its first block, the conflict gone, and the next edit saves.
    await enter();
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    await click(CONFIRM);
    await wait(`editor.section.blocks[0].heading === 'Saved in another tab' && !editor.readOnly`);
    await wait("document.activeElement?.closest('[data-block-id]')?.dataset.blockId === 'h1'");
    assert.equal(await evaluate('editor.section.blocks[0].heading'), 'Saved in another tab');
    assert.equal(await status(), '');
    assert.equal(await evaluate(`document.querySelector('${WRAP}').hidden`), true);
    assert.equal(await evaluate("editor.hasAttribute('draft-unsaved')"), false);
    assert.equal(await evaluate(`document.querySelector('${PUBLISH}').title`), 'Run Check page first');
    await shot('05-loaded');
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed again' } })`),
      true);
    for (let tries = 0; (await draft()).section.blocks[0].heading !== 'Typed again'; tries++) {
      assert.ok(tries < 100, 'the edit after Load saves');
      await pause(50);
    }
    await wait("!editor.readOnly && !editor.hasAttribute('draft-unsaved')");
  });
}

test('an Undo reset refused for a newer version says why, and Load asks only for the page from before Reset', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, click, wait, shot, status, draft, enter, elsewhere } = await open(t, 390, 'dark', 32);
  assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } })`), true);
  await wait(`editor.rev === '2' && !editor.readOnly`);
  await resetPage(evaluate, click);
  await wait(`!document.getElementById('undo-reset').hidden && !editor.readOnly`);
  await elsewhere();
  await evaluate("document.querySelector('#undo-reset button').focus()");
  await enter();
  await wait(`document.activeElement?.id === 'draft-error' && ${whole(['#draft-error', LOAD])}`);
  await shot('06-undo-reset-refused');
  assert.equal(await status(), 'This page changed somewhere else after the reset, so the reset can’t be undone.');
  assert.deepEqual(await evaluate(`[document.getElementById('undo-reset').hidden,
    document.getElementById('copy-edit').hidden, document.querySelector('${PUBLISH}').title]`), [true, true, HELD]);
  await evaluate(`document.querySelector('${LOAD}').focus()`);
  await enter();
  await wait("document.querySelector('ui-dialog-content:not([hidden])')");
  assert.match(await evaluate("document.querySelector('ui-dialog-content:not([hidden])').textContent"),
    /The page from before Reset will be lost\. This can’t be undone\./);
  await click(CONFIRM);
  await wait(`editor.section.blocks[0].heading === 'Saved in another tab' && !editor.readOnly`);
  await wait("document.activeElement?.closest('[data-block-id]')?.dataset.blockId === 'h1'");
  assert.equal((await draft()).section.blocks[0].heading, 'Saved in another tab');
  assert.equal(await status(), '');
  await shot('07-loaded');
});

// Undo reset, a save in another tab, then Redo of Reset: the reset carries this tab's rev, so it is refused, not
// written over the newer version, and the tab offers Load as after any conflict.
for (const [width, scheme, px] of RUNS) {
  test(`a Redo of Reset refused for a newer version is a conflict at ${width} in ${scheme}, ${px} px text`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, click, wait, shot, status, draft, enter, elsewhere } = await open(t, width, scheme, px);
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } })`), true);
    await wait(`editor.rev === '2' && !editor.readOnly`);
    await resetPage(evaluate, click);
    await wait(`editor.rev === '3' && !editor.readOnly`);
    await evaluate("document.querySelector('#undo-reset button').focus()");
    await enter();
    await wait(`editor.rev === '4' && !editor.readOnly`);
    await elsewhere();
    await evaluate(`document.querySelector('${REDO}').focus()`);
    await enter();
    await wait(`document.activeElement?.id === 'draft-error' && ${whole(['#draft-error', LOAD])}`);
    await shot('08-redo-reset-refused');
    assert.equal(await status(), 'This page changed somewhere else, so it wasn’t reset.');
    const kept = await draft();
    assert.deepEqual([kept.rev, kept.section.blocks[0].heading], ['5', 'Saved in another tab'], 'nothing is reset');
    assert.deepEqual(await evaluate(`[editor.getAttribute('draft-unsaved'), document.querySelector('${WRAP}').hidden,
      document.getElementById('copy-edit').hidden, document.querySelector('#reset').hasAttribute('disabled'),
      document.getElementById('reset-held').hidden, document.querySelector('${PUBLISH}').title,
      document.querySelector('${REDO}').title]`), ['conflict', false, true, true, false, HELD, 'Redo']);
    await evaluate(`document.querySelector('${LOAD}').focus()`);
    await enter();
    await wait(`editor.section.blocks[0].heading === 'Saved in another tab' && !editor.readOnly`);
    assert.equal(await status(), '');
    await shot('09-redo-reset-loaded');
  });
}
// Named in this draft, so that it runs here.
