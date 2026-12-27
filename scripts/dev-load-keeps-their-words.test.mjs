// In Chrome, with a real mouse and keys: Load the newer version while "Edit paragraph" is open. Cancel in its question
// leaves the form as it was. Yes shows the page as the server has it, with what somebody else wrote in the paragraph.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openConflictTab } from '../test-support/conflict-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const THEIRS = 'What somebody else wrote.', MINE = 'My own words, not applied';
const EDIT = 'ui-button[aria-label="Edit paragraph"] [data-slot=button]';
const BOX = 'bp-agility [role=group][aria-label="Edit paragraph"] textarea';
const LOAD = '#load-newer [data-slot=button]', ASKS = 'ui-dialog-content:not([hidden])';
const CONFIRM = 'ui-dialog-close[value=load] button';

test('Load shows the newer version as it is stored, also with “Edit paragraph” open', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, click, key, send, wait, shot, draft, url } = await openConflictTab(t, 1440, 'light', 16);
  assert.equal(await evaluate("document.querySelectorAll('[data-slot=agility-canvas]').length"), 1);
  const page = await draft(), theirs = page.section.blocks.find((/** @type {any} */ { id }) => id === 'p1');
  delete theirs.content;
  theirs.text = THEIRS;
  const put = await fetch(new URL('/api/draft', url), { method: 'PUT',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(page) });
  assert.equal(put.status, 200);
  const { rev } = await draft();

  // This tab's own edit is refused, and taken back: nothing on the page itself is unsaved.
  await evaluate("editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed here' } })");
  await wait("editor.getAttribute('draft-unsaved') === 'conflict' && !editor.readOnly");
  await evaluate('editor.undo()');
  await evaluate("editor.select(['p1'])");
  await wait(`!!document.querySelector('${EDIT}')`);
  await evaluate(`document.querySelector('${EDIT}').click()`);
  await wait(`document.activeElement === document.querySelector('${BOX}')`);
  await evaluate(`document.querySelector('${BOX}').select()`);
  await send('Input.insertText', { text: MINE });
  await evaluate(`document.querySelector('${BOX}').setSelectionRange(3, 6)`);
  await evaluate(`(() => {
    const send = window.fetch;
    window.sent = [];
    window.fetch = (path, init) => {
      if (init?.method) window.sent.push(init.method + ' ' + path);
      return send(path, init);
    };
  })()`);

  await click(LOAD);
  await wait(`!!document.querySelector('${ASKS}')`);
  assert.match(await evaluate(`document.querySelector('${ASKS}').textContent`),
    /Words you haven’t applied will be lost\. Press Copy my edit first to keep them\./);
  await shot('10-form-asks');
  await key('Escape');
  await wait(`!document.querySelector('${ASKS}')`);
  assert.deepEqual(await evaluate(`(() => { const box = document.querySelector('${BOX}');
    return [box?.value, box?.selectionStart, box?.selectionEnd, box?.readOnly]; })()`), [MINE, 3, 6, false]);

  await click(LOAD);
  await wait(`!!document.querySelector('${ASKS}')`);
  await click(CONFIRM);
  await wait(`editor.rev === ${JSON.stringify(rev)} && !editor.readOnly`);
  await pause(500); // a save that was sent after all would be there by now
  await shot('11-form-loaded');
  assert.deepEqual(await evaluate(`[editor.section.blocks.find(({ id }) => id === 'p1').text,
    !!document.querySelector('${BOX}'), editor.hasAttribute('draft-unsaved'), window.sent]`),
  [THEIRS, false, false, []]);
  const now = await draft();
  assert.deepEqual([now.rev, now.section.blocks.find((/** @type {any} */ { id }) => id === 'p1').text], [rev, THEIRS]);
});
